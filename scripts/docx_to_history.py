#!/usr/bin/env python3
"""
Convert a Word history document (.docx) into a region's history.json.

Usage:
    python scripts/docx_to_history.py "worlds/Morthia/History of Morthia.docx" worlds/Morthia/history.json
    python scripts/docx_to_history.py "worlds/Askeris/History of Askeris.docx" worlds/Askeris/history.json

Each world (Morthia, Askeris, ...) has its own history document and its own
history.json. The document's Title must name the world, e.g. "History of Askeris";
the script refuses to write one world's history into another world's folder.

How to write the Word document (see "History Template.docx"):
    Title style      -> page title, e.g. "History of Morthia" (optional)
    Heading 1        -> an Era. Put a date span in brackets at the end if you like:
                          "The Age of Founding (0 – 450)"
    Heading 2        -> an Event, written as "Year – Title":
                          "312 – The Founding of Kinall City"
                        (a plain hyphen "-" or a colon ":" also works)
    Heading 3        -> a sub-heading inside an era or event's text
    Normal text      -> paragraphs. Text right under an era heading is the era's
                        overview; text under an event heading is that event's story.
    Bold / italic and bulleted or numbered lists are kept.

Anything before the first Heading 1 (instructions, notes) is ignored.
Needs only Python 3 — no extra packages.
"""

import html
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def load_style_names(z):
    """Map style IDs (e.g. 'Heading1', or localised IDs) to lower-case style names."""
    names = {}
    try:
        root = ET.fromstring(z.read("word/styles.xml"))
    except KeyError:
        return names
    for st in root.iter(f"{W}style"):
        sid = st.get(f"{W}styleId")
        name = st.find(f"{W}name")
        if sid and name is not None:
            names[sid] = name.get(f"{W}val", "").lower()
    return names


def is_on(el):
    """A w:b / w:i toggle is on unless its val says otherwise."""
    if el is None:
        return False
    return el.get(f"{W}val", "true").lower() not in ("false", "0", "off", "none")


def paragraph_parts(p):
    """Return (plain_text, html_text) for a paragraph, keeping bold and italic."""
    plain, rich = [], []
    for r in p.iter(f"{W}r"):
        rpr = r.find(f"{W}rPr")
        bold = is_on(rpr.find(f"{W}b")) if rpr is not None else False
        ital = is_on(rpr.find(f"{W}i")) if rpr is not None else False
        for child in r:
            if child.tag == f"{W}t":
                t = child.text or ""
                plain.append(t)
                piece = html.escape(t, quote=False)
                if ital:
                    piece = f"<em>{piece}</em>"
                if bold:
                    piece = f"<strong>{piece}</strong>"
                rich.append(piece)
            elif child.tag == f"{W}tab":
                plain.append(" ")
                rich.append(" ")
            elif child.tag in (f"{W}br", f"{W}cr"):
                plain.append(" ")
                rich.append("<br>")
    text = "".join(plain).strip()
    out = "".join(rich).strip()
    out = out.replace("</strong><strong>", "").replace("</em><em>", "")
    return text, out


def paragraph_kind(p, style_names):
    ppr = p.find(f"{W}pPr")
    style_id, is_list, ordered = "", False, False
    if ppr is not None:
        ps = ppr.find(f"{W}pStyle")
        if ps is not None:
            style_id = ps.get(f"{W}val", "")
        is_list = ppr.find(f"{W}numPr") is not None
    name = style_names.get(style_id, style_id).lower()
    compact = name.replace(" ", "")
    if compact == "title":
        return "title", False
    for level in ("1", "2", "3"):
        if compact == f"heading{level}":
            return f"h{level}", False
    if "list" in name:
        is_list = True
        ordered = "number" in name
    if is_list:
        return ("ol" if ordered else "ul"), True
    return "p", False


SPAN_RE = re.compile(r"^(.*?)\s*\(([^()]*)\)\s*$")
EVENT_RE = re.compile(r"^\s*(.+?)\s*(?:[–—]|\s-\s|:)\s*(.+)$")


def split_era(text):
    m = SPAN_RE.match(text)
    if m and m.group(2).strip():
        return m.group(1).strip(), m.group(2).strip()
    return text.strip(), ""


def split_event(text):
    m = EVENT_RE.match(text)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return "", text.strip()


def slugify(text, taken):
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "item"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}-{n}", n + 1
    taken.add(slug)
    return slug


class Body:
    """Collects HTML blocks, grouping consecutive list items into one list."""

    def __init__(self):
        self.blocks, self.list_tag, self.items = [], None, []

    def flush(self):
        if self.items:
            lis = "".join(f"<li>{i}</li>" for i in self.items)
            self.blocks.append(f"<{self.list_tag}>{lis}</{self.list_tag}>")
        self.list_tag, self.items = None, []

    def add(self, kind, rich):
        if kind in ("ul", "ol"):
            if self.list_tag != kind:
                self.flush()
                self.list_tag = kind
            self.items.append(rich)
        else:
            self.flush()
            if kind == "h3":
                self.blocks.append(f"<h4>{rich}</h4>")
            else:
                self.blocks.append(f"<p>{rich}</p>")

    def html(self):
        self.flush()
        return "\n".join(self.blocks)


def convert(docx_path):
    with zipfile.ZipFile(docx_path) as z:
        style_names = load_style_names(z)
        root = ET.fromstring(z.read("word/document.xml"))

    title, eras = "", []
    era = event = None
    body = None
    era_slugs = set()

    def close_body():
        if body is None:
            return
        target = event if event is not None else era
        if target is not None:
            target["body" if event is not None else "summary"] = body.html()

    for p in root.iter(f"{W}p"):
        kind, _ = paragraph_kind(p, style_names)
        plain, rich = paragraph_parts(p)
        if not plain:
            continue

        if kind == "title" and not eras:
            title = plain
        elif kind == "h1":
            close_body()
            name, span = split_era(plain)
            era = {"id": slugify(name, era_slugs), "name": name, "span": span,
                   "summary": "", "events": [], "_slugs": set()}
            eras.append(era)
            event, body = None, Body()
        elif era is None:
            continue  # instructions / notes before the first era
        elif kind == "h2":
            close_body()
            year, ev_title = split_event(plain)
            event = {"id": slugify(f"{year} {ev_title}", era["_slugs"]),
                     "year": year, "title": ev_title, "body": ""}
            era["events"].append(event)
            body = Body()
        else:
            body.add(kind, rich)

    close_body()
    for e in eras:
        del e["_slugs"]
    return {"title": title, "eras": eras}


def known_worlds():
    """World folders: folders in worlds/ that have a places.json."""
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worlds")
    if not os.path.isdir(root):
        return []
    return sorted(d for d in os.listdir(root)
                  if os.path.isfile(os.path.join(root, d, "places.json")))


def check_world(title, dest):
    """Stop one world's history from being written into another world's folder."""
    worlds = known_worlds()
    target = os.path.basename(os.path.dirname(os.path.abspath(dest)))
    if target not in worlds:
        sys.exit(f"Stopped: {dest} is not inside a world folder ({', '.join(worlds)}).\n"
                 f"Write it to e.g. worlds/{worlds[0] if worlds else 'Morthia'}/history.json")
    named = [w for w in worlds if re.search(rf"\b{re.escape(w)}\b", title, re.I)]
    if not title or not named:
        sys.exit(f"Stopped: the document's Title doesn't name a world.\n"
                 f"Give it a Title line like \"History of {target}\" so it can't end up in the wrong world.")
    if target not in named:
        sys.exit(f"Stopped: this document is the history of {', '.join(named)}, "
                 f"but you asked to write it to {target}'s folder ({dest}).\n"
                 f"Use worlds/{named[0]}/history.json instead.")
    return target


def main():
    args = [a for a in sys.argv[1:] if a != "--force"]
    force = "--force" in sys.argv[1:]
    if len(args) != 2:
        print(__doc__)
        sys.exit(1)
    src, dest = args
    data = convert(src)
    if not force:
        world = check_world(data["title"], dest)
        data["world"] = world
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    n_events = sum(len(e["events"]) for e in data["eras"])
    print(f"Wrote {dest}: {len(data['eras'])} eras, {n_events} events")
    for e in data["eras"]:
        span = f" ({e['span']})" if e["span"] else ""
        print(f"  {e['name']}{span}: {len(e['events'])} events")
        for ev in e["events"]:
            if not ev["year"]:
                print(f"    ! No year found in \"{ev['title']}\" — write it as \"Year – Title\"")


if __name__ == "__main__":
    main()
