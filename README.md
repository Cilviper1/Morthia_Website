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
| `/world/?region=Morthia` | The world map. Click a place for its details and location map | `world/index.html`, `renderMap.js` |
| `/explore/?region=Morthia` | Search and filter every place | `explore/` |
| `/history/?region=Morthia` | History timeline (eras and events); upload a new Word history | `history/` |
| `/editor/?region=Morthia` | Draw and edit places, their location maps, and publish | `editor/` |
| `/manage/` | Add, rename, re-map or delete regions | `manage/` |

Old addresses (`/Morthia/`, `/Askeris/`, `/Morthia/editor.html`, `/Morthia/history.html`)
still work: they forward to the pages above.

## Layout

```
index.html, style.css     Landing page and the look shared by every page
regions.js                The list of regions (see "Regions" below)
freshness.js              Waits for a just-published change to go live before showing data
renderMap.js              World map page code

world/ explore/ history/ editor/ manage/     One folder per page (HTML, JS, CSS)

Morthia/  Askeris/        One folder per region: its data
  places.json             Every place: shape, type, leader, description, ...
  history.json            The history timeline

images/                   Region maps and landing-page pictures, plus the site icon
Location_images/<World>/  Location maps, named exactly like the place (see its README)
Documents/                Campaign notes (private) and Documents/<World>/History of <World>.docx

netlify/functions/        Publishing (each change is one commit to this repo)
  upload-places.mjs         Editor: "Publish to site"
  upload-history.mjs        History: upload a Word history
  location-image.mjs        Editor: add / replace / remove a location map
  manage-regions.mjs        Manage regions page
netlify/lib/publish.mjs   Shared by the functions: password check, input checks, GitHub commits
netlify.toml              Netlify settings (functions folder; keeps private Documents/ files off the site)
package.json              The one package the functions need (@netlify/blobs)

scripts/                  Offline helpers (Python), not used by the site
  docx_to_history.py        Word history -> history.json, by hand
  scale_coords.py           One-off conversion of old map coordinates
```

## Regions

`regions.js` holds the region list as a plain JSON block between the
`BEGIN REGION DATA` and `END REGION DATA` lines: each region's map picture,
landing-page picture and map size. Every page reads it, and a region's data
always lives in `<Region>/places.json` and `<Region>/history.json`.

Use the **Manage regions** page to change regions. It rewrites that block and
moves or creates the files in one commit, so there's no need to edit it by hand.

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

After a wrong password, all publishing is refused for 5 minutes
(`checkPassword` in `netlify/lib/publish.mjs`). The time of the last wrong guess
is kept in Netlify Blobs, which needs no setup on Netlify.

Netlify Functions accept requests up to 6 MB, so pictures are made smaller in
the browser (to about 4 MB) before they're uploaded.

## Private files

`Documents/1. Notes.docx` and `Documents/1. Data.xlsx` are private campaign notes.
`netlify.toml` stops the live site from serving any file directly inside
`Documents/`. The world folders (`Documents/<World>/`) can be downloaded from the
History page, so keep only player-facing files there. Anyone who can see this
repo on GitHub can read every file, so keep the repo private.

## Working on the site

Open the files with any local web server, for example
`python3 -m http.server` in this folder, then visit `http://localhost:8000/`.
The map pages work locally; publishing only works on Netlify, where the
functions and their settings live.
