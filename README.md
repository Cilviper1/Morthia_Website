# Morthia website

Interactive maps for the D&D worlds **Morthia** and **Askeris**: a clickable world
map per region, a searchable list of places, a history timeline, and editing tools
for the Dungeon Master. The worlds are completely separate and never share data.

The site is plain HTML, CSS and JavaScript with no build step. Netlify serves it
from the `main` branch, and a few small Netlify Functions let the editing pages
publish changes back to this repo.

## Pages

| Address | What it is | Files |
|---|---|---|
| `/` | Landing page: pick a region | `index.html` |
| `/welcome/` | What visitors can do on the site (linked from the landing page) | `welcome/` |
| `/credits/` | Credits and special thanks (the "Credits" link, bottom right of every page) | `credits/` |
| `/world/?region=Morthia` | The world map. Click a place for its details and location map | `world/` |
| `/explore/?region=Morthia` | Search and filter every place | `explore/` |
| `/history/?region=Morthia` | History timeline (eras and events); upload a new Word history | `history/` |
| `/editor/?region=Morthia` | DM: draw and edit places, hidden places, private DM notes, location maps, and publish | `editor/` |
| `/manage/` | DM: add, rename, re-map or delete regions | `manage/` |

Visitors don't see links to the DM pages. **DM login** (top right of every page)
checks the password and then shows Editor / Manage regions links on that device
until "Log out". Only "logged in" is remembered, never the password, and every DM
page still asks for the password before changing anything.

Old addresses (`/Morthia/`, `/Askeris/`, `/Morthia/editor.html`, `/Morthia/history.html`)
still work: they forward to the pages above.

## Layout

```
index.html, style.css     Landing page and the look shared by every page
regions.js                The list of regions (see "Regions" below)
freshness.js              Waits for a just-published change to go live before showing data
dm-login.js               The "DM login" corner: shows the DM page links after the password

world/ explore/ history/ editor/ manage/     One folder per page: its HTML, JS and CSS

worlds/<World>/           Everything one world has (see worlds/README.md):
  places.json               every place: shape, type, leader, description, ...
  history.json              the history timeline
  map and landing pictures  file names in regions.js
  locations/                location maps, named exactly like the place
  party.json                the party's position and trail (editor's Party tab)
  factions.json             factions and kingdoms with their areas (editor's Factions tab)
  History of <World>.docx   the Word history

images/favicon.png        The site icon
Documents/                Private: campaign notes, each world's DM notes, hidden places and
                          secret factions (Documents/<World>/dm-notes.json, hidden-places.json,
                          hidden-factions.json) and deleted
                          regions' Word histories; never served by the site
Morthia/, Askeris/        Old addresses only: they forward to the pages above

netlify/functions/        Publishing (each change is one commit to this repo)
  upload-places.mjs         Editor: "Publish to site"
  upload-history.mjs        History: upload a Word history
  location-image.mjs        Editor: add / replace / remove a location map
  manage-regions.mjs        Manage regions page
  dm-notes.mjs              Editor: show the private data - DM notes and hidden places (password)
  dm-login.mjs              DM login: check the password
  party.mjs                 Editor: publish the party's position and trail
  factions.mjs              Editor: publish factions and kingdoms (secret ones kept private)
netlify/lib/publish.mjs   Shared by the functions: password check, input checks, GitHub commits
netlify.toml              Netlify settings (functions folder; keeps Documents/ off the site)
package.json              The one package the functions need (@netlify/blobs)

scripts/                  Offline helpers (Python), not used by the site
  docx_to_history.py        Word history -> history.json, by hand
  scale_coords.py           One-off conversion of old map coordinates
```

## Regions

`regions.js` holds the region list as a plain JSON block between the
`BEGIN REGION DATA` and `END REGION DATA` lines: each region's map picture,
landing-page picture and map size. Every page reads it, and everything else a
region has is in its folder, `worlds/<Region>/`.

Use the **Manage regions** page to change regions. It rewrites that block and
creates, renames or deletes the region's folder in one commit, so there's no need
to edit it by hand. Deleting a region keeps its Word history in
`Documents/<Region>/`.

## Publishing and setup

The editing pages publish through the Netlify Functions, which commit to GitHub;
Netlify then redeploys the site, usually within a minute or two. Pages wait for
the new data to go live before showing it.

The functions need these environment variables in Netlify
(Site configuration → Environment variables):

| Variable | Value |
|---|---|
| `UPLOAD_PASSWORD` | The password typed on the publishing pages |
| `GITHUB_TOKEN` | A fine-grained GitHub token for this repo with **Contents: read and write** |
| `GITHUB_REPO` | `Cilviper1/Morthia_Website` |
| `GITHUB_BRANCH` | `main` (optional; `main` is the default) |

After a wrong password, that visitor (their IP address) can't try again for
5 minutes; other visitors, including the DM, aren't affected
(`checkPassword` in `netlify/lib/publish.mjs`). The time of each wrong guess is
kept in Netlify Blobs, which needs no setup on Netlify.

Netlify Functions accept requests up to 6 MB, so pictures are made smaller in
the browser (to about 4 MB) before they're uploaded.

## Private files

`Documents/` holds private files: the campaign notes (`1. Notes.docx`,
`1. Data.xlsx`), each world's DM notes (`Documents/<World>/dm-notes.json`, written
by the editor's private DM Notes box), its hidden places
(`Documents/<World>/hidden-places.json`) and the Word histories of deleted regions.

**Hidden places.** In the editor, "Unlock private data" (password) shows the hidden
places, and "Hidden from players" hides or reveals a place. On "Publish to site",
hidden places go to the private file and every other place to the public
`places.json`, so visitors' pages never receive hidden ones. A hidden place's
location map picture is still a public file, so give it one only when revealed if
the picture itself is a spoiler. `netlify.toml` stops
the live site from serving anything in it. Everything under `worlds/` is public
(players can open it), so keep private notes out of there. Anyone who can see this
repo on GitHub can read every file, so keep the repo private.

## Measuring distances

Each map can have a scale (`scale` in `regions.js`). In the editor, "📏 Map scale":
click two points a known distance apart (e.g. across one hex) and enter that
distance in miles or km. The world map then has a Measure button (ruler icon): click
points along a route to see its length and the travel time at D&D 5e paces
(slow 18, normal 24, fast 30 miles a day; sailing ship 48). Replacing a map with
"stretch shapes" adjusts the scale to match.

## On the world map

- **Links to one place:** `world/index.html?region=Morthia&place=Carran` opens Carran.
  "🔗 Copy link" (map details panel and Explore) copies one.
- **Search:** "Find a place" (top right; press /).
- **Linked lore:** other places a description or history mentions link to them.
- **The party:** set in the editor's Party tab. **Characters** have a name, race, class(es)
  and levels, a portrait (an uploaded picture, stored in `worlds/<World>/party/`, or a link)
  and a short description and character sheet link (e.g. D&D Beyond). **Groups** are markers
  on the map, each with a trail colour (the swatch on its card): choose one, turn on Move
  and click the map (each click extends its trail);
  "Split…" sends some members off from where the group stands, and "Rejoin" merges a group
  back into another (its trail stays). "Publish party" saves `worlds/<World>/party.json`.
  On the map, clicking a group lists its members; the Party button (flag) flies to the
  groups, then hides them, then shows them again.
- **Factions and kingdoms:** set in the editor's ⛨ Factions tab. Add a faction, pick a
  colour, then "Draw an area" (click around its border; Enter finishes) or copy a
  place's outline; "Publish factions". On the map, the Factions button (⛨, below the buttons on
  the left) lists them with their colours; visitors tick the ones they want to see, and
  the choice is remembered in their browser. A faction marked "Hidden from players"
  goes to `Documents/<World>/hidden-factions.json` instead (unlock the private data
  first). Each faction's "Edge" is a dashed border or a soft blur; a soft edge has its
  own "Blur width", which covers the same ground at any zoom. Replacing a map with
  "stretch shapes" stretches the areas too.
- **Save the view as an image:** the camera button (bottom right) saves what's on screen
  as a JPEG: the map, any factions turned on (with a legend), the party, and the
  world's name. Only what visitors can already see goes in.

## Icons

Buttons use small white line icons from `regions.js` (`icon('search')`, or
`<span data-icon="search"></span>` in a page's HTML), drawn in the text colour, plus the
plain ⛨ and ☰ symbols. Avoid colour emoji so the icons stay consistent.

## Link previews

The public pages have preview tags (title, description and `images/share-preview.jpg`)
so a shared link shows a card in Discord and other apps. The picture's address
includes the site's domain (`https://cilviper-worldviewer.netlify.app/...`); if the site's
address changes, update `og:image` in `index.html`, `world/`, `explore/` and `history/`.

## Working on the site

Open the files with any local web server, for example
`python3 -m http.server` in this folder, then visit `http://localhost:8000/`.
The map pages work locally; publishing only works on Netlify, where the
functions and their settings live.
