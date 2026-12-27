# Cilviper's World Viewer (Morthia website)

Interactive maps for the D&D worlds **Morthia** and **Askeris**: a clickable world map
for each world, a searchable list of places, a history timeline, and editing tools for
the Dungeon Master (DM). The worlds are completely separate and never share data.

The site is plain HTML, CSS and JavaScript with no build step. Netlify serves it from
the `main` branch (https://cilviper-worldviewer.netlify.app/), and a few small Netlify
Functions let the DM's pages publish changes back to this repository: each change is
one commit. Map data and history show on the next page load; anything else (a new map, a
location map) once Netlify has rebuilt the site, a minute or two later.

The site began as a fork of Matteo Miceli's
[Pyre_Website](https://github.com/matteomiceli/Pyre_Website) (see `credits/`).

**Contents:**
[Pages](#pages) ·
[Features](#features) ·
[How it fits together](#how-it-fits-together) ·
[DM login and security](#dm-login-and-security) ·
[Folder layout](#folder-layout) ·
[Data files](#data-files) ·
[Code reference](#code-reference) ·
[Netlify Functions](#netlify-functions) ·
[Setup](#setup) ·
[Working on the site](#working-on-the-site) ·
[Known limitations](#known-limitations) ·
[Planned features](#planned-features)

---

## Pages

| Address | What it is | Files |
|---|---|---|
| `/` | Landing page: pick a world | `index.html` |
| `/welcome/` | What visitors can do on the site, and the DM (while logged in) | `welcome/` |
| `/credits/` | Credits and special thanks (the "Credits" link, bottom right of every page) | `credits/` |
| `/make-your-own/` | How to make your own copy from the starter template (GitHub + Netlify), linked as "Make my own site!" in the header's top-left corner (logged out) | `make-your-own/` |
| `/world/?region=Morthia` | The world map | `world/` |
| `/explore/?region=Morthia` | Search and filter every place | `explore/` |
| `/history/?region=Morthia` | History timeline (eras and events) | `history/` |
| `/editor/?region=Morthia` | **DM only:** places, hidden places, DM notes, location maps, map scale, party, factions, encounters, fog | `editor/` |
| `/manage/` | **DM only:** add, rename, re-map or delete worlds | `manage/` |

Every page's header reads *Home – Regions – Map | TITLE | Explore – History*. The **DM
login** button sits in the top-right corner of every page (see [DM login and
security](#dm-login-and-security)).

Old addresses (`/Morthia/`, `/Askeris/`, `/Morthia/editor.html`, `/Morthia/history.html`)
still work: the small pages in `Morthia/` and `Askeris/` forward to the pages above.

## Features

### For everyone

- **World map:** click a place for its details (leader, description) in the side
  panel. **Show Map** opens its location map, which can be zoomed (scroll, pinch,
  double-click, or − + Fit). Clicking empty map closes the panel.
- **Links to one place:** `world/index.html?region=Morthia&place=Carran` opens Carran.
  The 🔗 button in the details panel (and on Explore) copies one, and the address bar
  follows the open place.
- **Search** (magnifying glass, top right, or press `/`): type part of a name or
  alias. Accents don't matter ("aerduluk" finds "Aërduluk").
- **Linked lore:** places named in a description or a history event become links.
- **Measure** (ruler): click points along a route to see its length and travel time at
  D&D 5e paces (slow 18, normal 24, fast 30 miles a day; a sailing ship 48). It
  appears once the DM has set the map's scale.
- **The party** (flag): each group's marker and its trail. The trail starts at a ring
  in its colour. Click a group to see its members (portrait, name, race, classes and
  levels, description, character sheet link); click a portrait to see it larger. The
  button flies to the groups, zoomed in as far as keeps them all on screen; then it hides
  them, then shows them again. With more than one group, hovering it (or tapping it, or
  reaching it with Tab) flies out a button for each, to go to just that one.
- **Back and forward** (< > at the top of the side panel, and of Explore's details): to
  whatever was open there before (a place, an encounter, a group), where you'd read to.
- **Encounters** (crossed swords, under the party's flag): every encounter in the order it
  happened, numbered from 1, with a filter by group. A group's history includes the
  encounters of groups that rejoined it. Markers with an icon for the kind of encounter show where each happened while
  the list is open. If they're sorted into sessions or chapters, each has a heading that folds
  its encounters away, markers too (remembered in the visitor's browser). Choose one to zoom there and read it:
  - who was involved;
  - the enemies, with pictures (combat), or a photo (other types);
  - what happened and how it ended.

  Previous / Next step through the chain of events.
- **Factions and kingdoms** (⛨): tick the ones to show as coloured areas. The choice
  is remembered in the visitor's browser.
- **Save image** (camera, bottom right): saves the current view as a JPEG with any
  factions shown (and a legend), the DM's fog (as players see it), the party and the world's name.
- **DM fog:** areas the DM has covered show as fog, given a cloudy texture (three layers of Perlin
  noise at 1x, 2x and 4x size, multiplied together, shading the fog's colour; `world/fog.js`); places under it can't be clicked,
  searched, opened by a link or found on Explore, and History doesn't link them.
  The logged-in DM gets a cloud button (bottom right, above Save image; icon only, no
  hover label, lit in the DM's view) that switches
  between the DM's view (the fog faint, outlined with a red dashed line, every place
  usable) and the players' view. Explore follows the same choice.
  The DM can also hover one area of a fog (it's outlined in gold) and click it to turn
  just that area off, e.g. to reveal it on a cast or shared screen; click it again to bring it
  back. This is remembered in that browser only (`fog-off:<World>`); the published fog
  doesn't change, so other players still see it until it's removed in the editor. Where
  the fog isn't hiding the map (the DM's view, or an area that's off), a click on a place
  opens the place as usual, so the DM can read what's under the fog; a click on fog that
  hides the map, or Shift+click on any fog area, turns that area off or on. While any area
  is off, a button above the cloud button (*Restore all fog*) turns them all back on.
- **Styles & Colours** (palette icon, top right of every page): six palettes, Original (Coastal Sea),
  Earthy-Green, Rock and Fire, Air and Skies, Night Mode and City Street Grey, each of whose
  colours can be changed, with the site following live (the tiles match the header, and
  the header's text the other text, unless those are unticked). Visitors can save their own beside
  them. Kept in the visitor's own browser.
  The logged-in DM can publish changed colours of a ready-made style for everyone (upload icon),
  bring back any version from before (clock icon), add new styles for everyone (Save As), and
  rename a style (pencil), drag the styles into another order and publish that. The star marks the site's default: what
  everyone sees until they pick a style of their own.
- **Map border** (picture frame, bottom left): a gallery of decorative borders to put round
  the map picture, for anyone (remembered in that browser, per world). Simple
  ones in black ink, stylized ones in colour, a slider for the width
  and a colour picker for the simple ones' background. It wraps the outside
  of the map, moves and zooms with it, and is included in Save image. Each picture on the
  Regions page wears the same border and has the button too; there it's Twine until one
  is picked. Styles: `world/borders.js`.
- **Explore:** filter places by name, type and region; the map highlights the one
  hovered or chosen. The type and region buttons in a place's details filter by it;
  click again for all.
- **History:** eras and their events, with a search box.

Map buttons show only an icon; their name slides out beside them on hover (except the DM's fog button, which is just the cloud).

### For the DM

Each editor tab's instructions wait behind the **!** at the end of the tab bar. The world
being edited is picked in the header's top-left corner; Map scale, Load / Export
places.json (and Load private data, if it didn't load) are in the ⋯ menu on the map.

- **Changing tabs** deselects whatever was selected (place, group, encounter, faction or
  fog). A place with unsaved changes asks first; the others keep their changes, ready to publish.
- **Editor, Edit / Add tab:** draw a place's shape (polygon or rectangle), cut holes
  in it (draw one, or cut out another place), fill in its details and Save. A place
  can be **hidden from players** (undiscovered) and can have **private DM notes**.
  Its **location map** picture is added, replaced or removed from the same form, and
  that change publishes straight away.
- **Moving points (Edit / Add, Factions and Fog tabs):** the selected place, faction or
  fog has a handle on each point. Drag one to move it (it snaps to a nearby point of
  another shape; hold Alt not to), drag a faint one between two points to add a point,
  Ctrl+Z to undo. To delete one (3 stay at least), press Del with the pointer on it,
  right-click it, or click it and choose *Delete point*. *Finished editing* puts the
  points away (for a place it's the same as Save). Outlines are separate
  copies: moving a border doesn't move a neighbour's. Save (places) and publish as usual.
- **All Places tab:** search the list; Edit, Fly to or Delete a place.
- **Party tab:** groups (each a marker with its own trail colour; click one to select it
  and open its members to the right of the map, laid out like the world map's side panel
  but editable, while places only show their name; *Move*, *Split…*,
  *Rejoin*) and characters (name, race, classes and levels, portrait uploaded or
  linked, description, character sheet link). *Publish party*.
  - **Group names:** every group remembers its party's original name. A split that
    leaves a group with one character names it after them (and follows that character's
    name). Rejoining sets the group back to the party's original name, unless you typed
    a name for it. Renaming the party itself renames it everywhere it's remembered.
- **Encounters tab:** events along the party's trails, in campaign order (↑ ↓ to
  reorder).
  - **Sessions or chapters:** *Add a session or chapter* makes a heading to sort them under,
    with a name to type, ↑ ↓ and ✕ (its encounters stay). The first takes every encounter so far.
    ↑ ↓ carry an encounter on into the next one, and its form has a *Session / chapter* list.
    Players don't see an empty one.
  - **Types:** Combat, Social, Exploration / discovery, Trap, puzzle or hazard, Rest,
    downtime or trade, and Story / quest milestone.
  - **Fields:** an optional title, the group, the spot, the players involved and what
    happened (including the outcome). Combat adds enemies (name, description, picture);
    the other types add a photo. Pictures are uploaded or linked.
  - **Placing:** a new encounter starts where its group stands; *Pick on the trail*
    moves it to the nearest point of the trail you click.
  - **Following the trail:** when a group's trail changes in the Party tab, its
    encounters left off the new trail move onto its nearest point. Any encounter off
    its group's trail is flagged, with *Move onto the trail*.
  - **Publishing together:** *Publish encounters* offers to publish the party's
    unpublished changes too, and *Publish party* does the same for encounters, so the
    encounters and the trails they sit on go live together.
  - **DM notes** on each encounter stay private. *Publish encounters*.
- **Factions tab:** factions and kingdoms with a colour, an edge (dashed or soft blur,
  with its own blur width) and one or more areas (draw one, or copy a place's
  outline). A faction can be hidden from players. Drag a faction by its ⠿ handle (or
  use the arrow keys on it) to change the order players see. *Publish factions*.
- **Fog tab:** cover parts of the map players haven't discovered. Each fog area has a
  name (only the DM sees it), a colour, an opacity, an edge (cloud border, soft blur or
  dashed border, with its cloud size or blur width), a fade (see-through at the border,
  full strength that far inside; off by default) and one or more areas (draw one, or
  copy a place's outline). The card says how many places it hides. Click a fog area on the
  map to select it (click again for one underneath); places can't be clicked while this
  tab is open. *Publish fog*.
- **Map scale** (in the ⋯ menu at the map's top right; a dot on ⋯ means the map has none yet): click two points a known distance apart and enter the distance;
  this switches on Measure for players.
- **Publish places** (bottom of the Edit / Add and All Places tabs): shows exactly what will change (added, changed, removed,
  revealed, hidden, notes) and asks for a tick before anything is removed.
- **Load / Export places.json** (in the ⋯ menu): a local backup of the editor's places (an export
  includes hidden places, so keep it private).
- **History page:** *Upload history document* (shown only to the DM): a Word file is
  checked, previewed on the page, then published.
- **Manage regions:** add a world (map picture and landing picture), rename it, give
  it a new map (keeping or stretching every shape, the party and the factions to the
  new size) or delete it.

## How it fits together

```
 Browser (static pages, served by Netlify)              Netlify Functions            GitHub repo
 ─────────────────────────────────────────              ─────────────────            ───────────
 regions.js      world list + shared helpers
 dm-login.js     DM login, DMAuth.post() ───────────►   dm-login.mjs (password ─► session)
 live.js         which versions are current? ─────────►   live.mjs (a list, kept in Netlify Blobs)
 world/ explore/ history/   load exactly those  ◄────   live.mjs  ◄──────────────────  worlds/<World>/*.json
 editor/ manage/ history upload ──── DMAuth.post() ──►  upload-places, party,   ──► one commit, and the list is
                                                        factions, location-image,   updated. Netlify redeploys
                                                        manage-regions,             (1–2 min) only if more than
                                                        upload-history, dm-notes    map data changed
 colour-picker.js  the site's own colour picker
```

- **Public data** lives in `worlds/<World>/`. Pages ask `live.mjs` which version of each file
  is current and load that one from GitHub (through Netlify's cache, so each version is only
  fetched once). So a publish shows on the next page load, and commits that only change map
  data or private files carry `[skip netlify]` and use no build minutes. If the list can't be
  reached, pages use the copy Netlify last deployed, which can be older; the editor then won't
  publish (`Live.behind()`). Changes pushed to GitHub by hand are noticed within a minute.
- **Speed:** the map picture comes in sizes (a 2048 and a 4096 pixel copy, and the full
  picture only once zoomed in: `addMapPicture`), and fog and soft-edged factions are drawn
  once into pictures that Leaflet moves and stretches with the map (`pictureLayer`), so
  panning and zooming redraw nothing. (Before, every move redrew all the fog, over a second
  with a dozen fog areas, and the browser re-blurred soft factions on every frame.)
- **Private data** (DM notes, hidden places, secret factions) lives in
  `Documents/<World>/`, which the site never serves (`netlify.toml`). Only the
  `dm-notes` function hands it to the logged-in DM.
- Every function checks the DM's session, checks all the data again on the server
  (it never trusts the page), then writes every file of a change in **one commit**
  (`commitFiles`). If someone else published at the same moment, the commit is refused
  and the DM is asked to publish again, so nothing is silently overwritten.

## DM login and security

**One login.** The DM enters the password once, in the **DM login** box. The server
(`netlify/functions/dm-login.mjs`) checks it and returns a **signed session** valid for
30 days. The browser keeps only that session (`localStorage` key `dm-session`), never
the password. Every DM action (publishing, loading private data, Manage regions, the
history upload) sends the session through `DMAuth.post()` in `dm-login.js`; no page
asks for the password again. The editor loads the private data (hidden places, secret
factions, DM notes) by itself when it opens.

**How a session works.** A session is `dm.<expiry>.<signature>`: an HMAC-SHA256 of the
expiry, keyed with `SESSION_SECRET` if set, otherwise with a key made from
`UPLOAD_PASSWORD` and `GITHUB_TOKEN`. The server keeps no list of sessions; it checks
the signature and the date. So:
- a session can't be forged or have its date changed;
- **changing the password** (or the token, or `SESSION_SECRET`) logs out every device;
- **Log out** forgets the session in that browser.

**Running out.** When a session runs out or is no longer accepted, the server answers
with code `login-expired`. The page opens the login box again and then carries on with
what the DM was doing, so no work is lost. DM pages opened without a session go to the
world map (Editor) or the Regions page (Manage regions).

**Wrong passwords.** After a wrong password, that visitor (their IP address) can't try
again for 5 minutes (`checkPassword`). Other visitors, including the DM elsewhere,
aren't affected. The times are kept in Netlify Blobs, hashed, and need no setup. A
password still works in place of a session for scripts, with the same lock.

**What's private.** `Documents/` is never served by the site (`netlify.toml` answers
"Page not found"). Everything under `worlds/` is public. Anyone who can see this
repository on GitHub can read every file, including `Documents/` and its history, so
**keep the repository private**.

`live.mjs` is the one function anyone can use. It only ever lists and hands out the kinds of
file in `isLive` (`netlify/lib/live.mjs`), all of them public: check there before adding any.

**Input safety.** Every text from the data files is shown as text, never as HTML
(`makeEl`, `textContent`). The server refuses `< > " \`` in names and `< >` in
descriptions, and history HTML is limited to a few tags (`upload-history.mjs`).
Leaflet loads with an integrity check, so a tampered copy from the CDN is refused.

## Folder layout

```
index.html, style.css      Landing page, and the look shared by every page
regions.js                 The world list (BEGIN/END REGION DATA block) and shared helpers
dm-login.js                DM login corner + DMAuth (every DM action goes through it)
page-fade.js               Pages fade in once their pictures are ready, and out when a link is followed
live.js                    Loads the newest version of the map data
site-header.js             The links in every page's header
pictures.js                Makes pictures smaller before they're sent
pop-ups.js                 Slides pop-up windows open and shut
resizable.js               Makes every pop-up window movable (by its title) and resizable (edges and corners)
palette.js                  The visitor's colours: palettes and the window to change them
styles.js, styles-history.json  The ready-made palettes, and the colours they had before
colour-picker.js           The site's own colour picker: hue ring, shades, HSV / HSL / RGB
welcome/  credits/  make-your-own/    Static pages

world/                     The world map
  index.html                 page; calls renderMap()
  renderMap.js               map, places, side panel, location map pop-up
  measure.js  search.js  party.js  encounters.js  factions.js  borders.js  save-view.js  fog.js    one tool each
explore/                   Explore page (explore.js, explore.css)
history/                   History page
  history.js                 eras, events, linked lore
  docx-reader.js             reads a Word history in the browser
  upload.js                  DM upload: check → preview → publish
editor/                    DM: map editor (see Code reference)
manage/                    DM: Manage regions

worlds/<World>/            Everything one world has (public; see worlds/README.md)
Documents/                 Private: campaign data, Documents/<World>/ private data,
                           Word histories and archived data of deleted worlds
images/                    favicon.png, share-preview.jpg (link preview card)
Morthia/, Askeris/         Old addresses: forward to the pages above

netlify/functions/         One file per DM action (see Netlify Functions)
netlify/lib/               Shared by the functions: publish.mjs (login, checks, commits), github.mjs,
                           live.mjs (what's current), clean.mjs (checking input), regions.mjs
netlify.toml               Netlify settings: functions folder; Documents/ kept off the site
package.json               The one package the functions need (@netlify/blobs)
scripts/docx_to_history.py Offline: Word history → history.json (the upload does this in the browser)
```

## Data files

All coordinates are `[lat, lng]` in **map units**: Leaflet's `CRS.Simple`, where the map
picture spans `[0, 0]` to `[height, width]` from `regions.js` and `lat` counts up from
the bottom.

| File | Shape |
|---|---|
| `regions.js` (REGION DATA block) | `{ "default": "Morthia", "regions": { "<World>": { image, thumb, small?, medium?, height, width, scale?, dmOnly? } } }`. `dmOnly: true`: only the logged-in DM sees the world on the site (Eldmere, the starter kit's sample world, is kept here this way as a test space); its files are still public to anyone who knows their address. `small` / `medium`: the map scaled to 2048 / 4096 pixels wide (WebP), shown when zoomed out; a world without them shows its full picture. Replacing a world's map in Manage regions drops them. `scale`: `{ distance, unit: "miles" \| "km", mapUnits }` means *distance* is *mapUnits* apart on the map. |
| `worlds/<World>/places.json` | `{ "<key>": { place, coords: [[lat,lng],…], holes?: [ring,…], type?, region?, leader?, alias?, description? } }`. The key is the place's first name and never changes, so links keep working when it's renamed. |
| `worlds/<World>/history.json` | `{ title, world, eras: [ { id, name, span, summary, events: [ { id, year, title, body } ] } ] }`. `body` and `summary` hold a few safe HTML tags. |
| `worlds/<World>/party.json` | `{ groups: [ { id, label, partyName?, nameFrom?, color, location, route, members, mergedInto? } ], characters: [ { id, name, race, classes: [ { name, level } ], description, link, portrait } ] }`. Older one-group files (`{ label, location, route }`) still read. |
| `worlds/<World>/party/<id>.<ext>` | Uploaded portraits (at most 512 px on the long side). |
| `worlds/<World>/encounters.json` | `{ chapters?: [ { id, name } ], encounters: [ { id, type, title, chapter?, group, location, players: [character id], description, picture?, enemies?: [ { id, name, description, picture } ] } ] }` in campaign order (the first is encounter 1). `type` is a key of `ENCOUNTER_TYPES` (`regions.js`); combat has `enemies`, the rest a `picture`. |
| `worlds/<World>/encounters/<encounter id>/<slot>.<ext>` | Uploaded encounter pictures (at most 1024 px): `photo`, or an enemy's id. |
| `worlds/<World>/factions.json` | `{ factions: [ { id, name, color, edge?: "soft", blur?, areas: [ring,…] } ] }` |
| `worlds/<World>/fog.json` | `{ fogs: [ { id, name, color, opacity, edge: "cloud" \| "soft" \| "dashed", size, fade?, areas: [ring,…] } ] }` (public: players' browsers draw it) |
| `worlds/<World>/locations/<Place>.<ext>` | Location map pictures, named exactly like the place. |
| `worlds/<World>/History of <World>.docx` | The Word history the History page was built from. |
| `Documents/<World>/dm-notes.json` | `{ "<place key>": "note" }` (private) |
| `Documents/<World>/hidden-places.json` | Same shape as places.json, for hidden places (private) |
| `Documents/<World>/hidden-factions.json` | Same shape as factions.json, for secret factions (private) |
| `Documents/<World>/encounter-notes.json` | `{ "<encounter id>": "note" }` (private) |

## Code reference

Every file starts with a comment saying what it does and what it uses; this is the map
of them. Globals are listed with the file that defines them.

### Shared (every page)

**`regions.js`**: the world list and small helpers every page uses.
- `REGION_DATA`, `REGIONS[key]`: each world's paths (`folder`, `image`, `thumb`, `small`, `medium`,
  `places`, `history`, `locations`, `party`, `factions`, `encounters`, `fog`, `wordHistory`, `home`), size
  and `scale`. `DEFAULT_REGION` is the default world.
- `worldShown(key)`: whether this visitor sees the world (DM-only ones need the DM login);
  `publicWorlds()`: the names everyone sees.
- `pickRegionKey(fallback)`: the page's world from `?region=`, then the page the
  visitor came from, then `fallback`.
- `makeEl(tag, cls, text)`: a new element with a class and text (never HTML);
  `smallButton(label, onClick)`: a small button for the panels on the map.
- `findLocationMap(region, place)`: the address of a place's map picture, or null.
- `PLACE_FIELDS`, `normalisePlaces(places, { skipHidden })`: places as the server
  keeps them, used to tell whether anything really changed.
- `trimToMap(map, bounds, except)`: nothing drawn on the world map shows past the picture's edge.
- `placeRings(info)`: a place's outline plus holes, for `L.polygon`.
- `descriptionParagraphs(text)`: blank lines → paragraphs, as text.
- `placeLink(world, key)`, `copyText(text)`, `copyLinkButton(world, key, cls, { iconOnly })`:
  links to one place.
- `keepMapInView(map, bounds, minPx = 1)`: however far a map is dragged or zoomed, at least
  `minPx` pixels of its picture stay on screen (world map, Explore and the editor).
- `addMapPicture(map, region, bounds)` → `{ sharpest(), full() }`: the map art in sizes
  (small straight away, medium and the full picture only when the zoom needs them, hidden
  again when it doesn't); `warmMapPicture(region)` starts the first one downloading early.
- `pictureLayer(map, { pane, levels })` → `{ set(items), remove() }`: shows things drawn
  once into canvases (`{ id, look, opacity, build(s) }`), at a soft level straight away and
  sharper ones made in quiet moments; `cachedPicture`, `pictureLevel`, `pictureCanvas`,
  `canvasOverlay` behind it. `softFactionLook` / `softFactionPicture`: a soft faction's picture.
- `placeNameIndex(places)`, `linkPlaceNames(root, index, { regionKey, skipKey, onOpen })`:
  linked lore (first mention of each place becomes a link).
- DM fog: `FOG_DEFAULTS`, `fogSize(f)`, `fogFade(f)`, `fogOpacity(f)`, `fogPuffs(f)` (the cloud edge: puffs
  set a little inside the border, so about a third of each shows past it),
  `inRing`, `fogCovers`, `placeAnchor(info)` (a place's middle), `foggedPlaceKeys(places, fogs)`,
  `loadFog(region, options)`, `fogDMView()` / `setFogDMView(on)`, `placesOutsideFog(places, region)`.
- `ICON_PATHS`, `iconMarkup(name)`, `icon(name)`, `iconLabel(el, name, text)`,
  `fillIcons(root)`: the white line icons; `<span data-icon="ruler">` in HTML is
  filled in automatically.
- `hoverLabel(button, text, side, anchor)`: the label that slides out beside a map
  button; returns `{ set(text) }`.
- `panelTrail(scroller)`: the < > buttons over a details panel and the history behind them.
- `ENCOUNTER_TYPES`: the kinds of encounter and their names; `ENCOUNTER_ICONS`: their icons.

**`dm-login.js`**: the DM login corner and `window.DMAuth`.
- `DMAuth.loggedIn()`, `DMAuth.login(text)`, `DMAuth.onChange(fn)`.
- `DMAuth.post(url, body)`: sends `body` + the session to a function; resolves with
  its reply or throws an `Error` whose message is ready to show. On `login-expired`
  it opens the login box and retries once.
- `DMAuth.actionForm({ label, busyLabel, fields, onCancel, check, canSubmit, action, onDone })`:
  the standard form in every DM dialog (fields, error line, submit, optional Cancel).
- `DMAuth.newDialog()`, `DMAuth.openDialog(dialog, ...content)`, `DMAuth.button(label, cls, fn)`:
  the DM's pop-up boxes.
- `window.editorHasUnpublished()`: on the editor, whether anything isn't published
  yet (asked before Log out and before switching worlds).

**`page-fade.js`** (in every page's `<head>`): hides the page until it's ready, then fades
it in; fades it out when a link to another page is followed. `PageFade.wait(promise)`: also
wait for this; `PageFade.go(url, { replace })`: fade out, then go. Slow pages show a small
ring, and any page is shown after 5 seconds at the latest.

**`palette.js`** (in every page's `<head>`): the visitor's colours. The site is built from eight
(`--header`, `--header-text`, `--tile`, `--background`, `--text`, `--gold`, `--edge`, `--field`, at the top of `style.css`);
this sets them from the palette chosen with the palette button in the header's corner.
The ready-made ones are in `styles.js`, which the DM's publishing rewrites; the colours each had
before are kept in `styles-history.json`. The few colours kept outside the eight on purpose (party
names, map marks, "Delete this encounter") are listed in `style.css` too.

**`pop-ups.js`**: slides pop-up windows open and shut. Works by itself on those in its `WINDOWS`;
`PopUps.show(el, from)` and `PopUps.leave(el, done)` for windows added to and removed from the page.

**`resizable.js`**: works by itself on the windows listed in its `WINDOWS` (dialogs, map
panels, location maps, colour picker, editor help). Code that sizes one of them skips it
once it has `data-sized`; a `userresize` event says it changed.

**`colour-picker.js`**: `ColourPicker.attach(button, { get, onInput, onChange })` opens the
picker from any button (the map borders, and the editor's groups, factions and fog).
`ColourPicker.swatch(cls, label, opts)` makes the button too; `ColourPicker.close()`.

**`live.js`** (in every page's `<head>`): `Live.load(url)` instead of `fetch` for anything in
`worlds/<World>/`, and `Live.optional(url)` for files that may not exist (null then).
`Live.picture(url)`: a portrait's or encounter picture's address. With `{ latest: true }`
(anything that saves what it loaded, like the editor) it checks with GitHub first;
`Live.behind()` is true if that failed. A world whose new map hasn't been deployed yet keeps
its old data until it has, since the two have to match.

**`site-header.js`** (straight after every page's `<header>`): the links in it, from the
header's `data-page` and `data-world`.

**`pictures.js`** (editor, Manage regions, history upload): `Pictures.small(file, longest,
quality)`, `Pictures.shrinkToFit(bmp, scale, limit, qualities, onStep)`, `Pictures.toBase64(blob)`,
`Pictures.extOf(type)`.

### World map (`world/`)

- **`renderMap.js`**: `renderMap(image, height, width, placesPath)` builds the page:
  - the map and the places' shapes;
  - `getInfo(info, key)`: the details panel;
  - `showInSidebar(...nodes)` (used by the party);
  - `collapseSidebar()`, `setPlaceInAddress(key)`, `flashPlace(layer)`;
  - the location map pop-up: `findLocationImage`, `openLocationMap(title, url, { picture })`,
    `fitLocationMap`, `zoomLocationMap`, `wireLocationZoom`, `closeLocationMap`;
  - `openPicture(title, url)`: party portraits and enemy pictures in a fixed 240×300
    frame under the search button;
  - `onSidebarLeave(fn)`: whoever filled the side panel hears when it's replaced or
    closed (the encounter markers hide then).
- **`measure.js`**: `MeasureTool.add(map, region)`, `MeasureTool.active`.
- **`search.js`**: `MapSearch.add(map, places, openPlace)`.
- **`party.js`**: `PartyLayer.add(map, region, { showInSidebar, openPicture })`,
  `PartyLayer.hidden()`, `PartyLayer.groups()`, `PartyLayer.characters()`.
  - `fitAll()`: the closest view with every group on screen;
  - `groupPicks(box, button, groups, go)`: the button's fly-outs, one per group.
- **`encounters.js`**: `EncounterLog.add(map, region, { showInSidebar, onSidebarLeave,
  openPicture, openPhoto, linkLore })`, called once the party has loaded.
  - `openList()`: the list and its group filter;
  - `openOne(e)`: one encounter, with Previous / Next;
  - `lineOf(group)`: a group plus every group that rejoined it;
  - `showMarkers()` / `hideMarkers()`.
- **`factions.js`**: `FactionLayer.add(map, region, world)`, `FactionLayer.shown()`, and
  `blurWidth` / `blurRadius` (shared with save-view). Soft factions are pictures
  (`softFactionPicture`, shown at `SOFT_OPACITY`); dashed ones are SVG shapes.
- **`borders.js`**: `MapBorder.add(map, region, world)`, `MapBorder.pictures(zoom)` (for Save
  image). `SIMPLE` and `STYLIZED` hold each border's bands, repeating pattern and corner; adding one there
  adds it to the gallery.
- **`save-view.js`**: `SaveView.add(map, region, world, shownFactions)`,
  `SaveView.render(...)`.
- **`fog.js`**: `FogLayer.add(map, fogs, { world, onChange })` (the world map, with the DM's
  view button and click-to-toggle), `FogLayer.draw(map, fogs, { dm, off, interactive, onToggle })`
  → `{ set, remove }` (also Explore and the editor), `FogLayer.click(latlng, { place, shift })`
  (renderMap.js asks it first on any map or place click), `FogLayer.activeFogs(fogs, world)`,
  `FogLayer.fogs()`, `blurPx`, `darker`, `textureTile`, `fadeIn` (the fade, also used by Save image), `dashedBorder`. A fog's
  areas are each filled on their own and then blurred and faded as one picture, so areas that
  overlap or meet join up without a seam (whichever way round they were drawn), and a dashed
  edge is one outline round them all. Each fog is drawn once into a picture (texture, puffs,
  blur and fade baked in, the texture fixed to the map) and shown with `pictureLayer`, so
  panning and zooming redraw nothing.

### Explore and History

- **`explore/explore.js`**: loads the places (`loadPlaces`, `buildPlaces`), filters them
  (`buildFilters`, `matches`, `render`), styles the map (`restyleLayers`, `setHover`)
  and shows one (`selectPlace`, `showDetails`). `syncUrl` keeps `?place=` in step.
- **`history/history.js`**: `showWorldChooser()` when no world is given;
  `showHistoryData(data)`, `renderEras`, `renderList`, `renderText`, `select`;
  `loadLoreIndex()` for linked lore; `safeFragment(html)` keeps only safe tags.
- **`history/docx-reader.js`**: `DocxHistory.read(file)` unzips a `.docx` and converts
  it the same way as `scripts/docx_to_history.py`: Title → title, Heading 1 → era,
  Heading 2 → event.
- **`history/upload.js`**: DM only: `chooseStep` → `checkStep` → `previewStep` →
  `publishStep`.

### Editor (`editor/`)

- **`editor.js`**: the map and the Edit / All Places tabs.
  - Globals: `REGION_KEY`, `REGION`, `map`, `placesData`, `editingKey`,
    `drawnPolygon`.
  - Rendering: `renderAllLayers`, `renderPlacesList`.
  - Editing: `loadPlaceForEditing`, Save, `clearForm`, `deletePlace`.
  - Holes: `addHole`, `setPickMode`.
  - `toast(message, type)`, and `loadDefaultPlaces()` on load.
- **`shared.js`**: `EditorKit`, the small parts the tabs share: `newId`, `roundPoint`,
  `groundDistance`, `smallButton`, `field`, `textInput`, `tickBox`, `onTab(name, fn)`, and
  `confirmPublish({ title, text, fields, check, action, done, said })`, the "Publish …?" box.
- **`areas.js`**: `areaEditor({ … })`, what the Factions and Fog tabs share: picking one, drawing
  and copying areas, its card's name, colour, delete button, chips and sliders.
- **`points.js`**: `PointEditor` (`edit({ owner, id, rings, color, outline, others,
  onChange, onDrag })`, `stop(owner)`, `buttons(done)`, `dragging`, `canUndo`): the handles on a shape's
  points, with snapping and undo. Each tool has a `syncPoints()` that shows or hides them.
- **`dm-notes.js`**: loads the private data on open. `window.DMNotes`: `show`,
  `save`, `remove`, `changed`, `unlocked`, `forPublish`, `markPublished`,
  `hiddenPublished`, `mergeHidden`.
- **`publish.js`**: "Publish places" (Edit / Add and All Places tabs): `diff(live, mine)`, then the confirm dialog.
- **`location-images.js`**: `window.LocationImages.show(key)`. `prepare()` shrinks a
  picture to fit the upload limit.
- **`scale.js`**: `ScaleTool` (`active`): pick two points, then `ask(units)`.
- **`party.js`**: `PartyTool` (`active`, `isOpen`, `unpublished()`, `redraw()`).
  - `groupCard`, `splitPanel`, `charRow`, `charForm`, `drawMap`;
  - `showDetails(on)`, `drawDetails`, `memberCard`: the editable panel right of the map.
  - `fromFile()`: reads old and new party.json.
- **`encounters.js`**: `EncounterTool` (`active` while picking a spot, `unpublished()`,
  `unlockNotes(notes)`).
  - `row`, `form`, `pictureField`, `drawMap`;
  - `snapToTrail(point, trail)`: the nearest point on a group's trail;
  - `offTrail(e)`, `partyChanged()`: flag encounters off their trail, and move them
    when a trail changes;
  - `readyToPublish()`, `publishNow()`: also used by the Party tab;
  - Reads the groups and characters from `PartyTool.state()`.
- **`factions.js`**: `FactionTool` (`active`, `unpublished()`, `unlockHidden(list)`).
  - `card`, `drawMap`, `grip` / `startDrag` (reordering). The rest is `areas.js`.
- **`fog.js`**: `FogTool` (`active`, `unpublished()`), also on `areas.js`. Its preview uses `../world/fog.js`.

### Manage regions (`manage/manage.js`)

- `render` / `wireCard`: one card per world, with forms for rename, new map and
  delete.
- `preparePictures(file)`: the map at full size, its lighter copies and a 1200 px landing picture.
- `publish(body, doneText)`, then `waitUntilLive` watches the live `regions.js`.

### Scripts

- **`scripts/docx_to_history.py`**: offline converter:
  `python scripts/docx_to_history.py "worlds/Morthia/History of Morthia.docx" worlds/Morthia/history.json`.
  It refuses to write one world's history into another world's folder.

## Netlify Functions

All but `live` take `POST` with a JSON body from the logged-in DM and answer JSON (`{ error }`
on failure). Each is `export default dmFunction(maxBytes, async (input, world) => …)`, which turns
anyone else away first. Shared code is in `netlify/lib/`:
- **`publish.mjs`**: `dmFunction`, `json`; `checkPassword`, `createSession`, `checkAuth`; `listFiles`,
  `commitFiles`; `validWorldName`, `checkWorldExists`; `worldFolder`, `notesPath`, `hiddenPath`, …;
- **`github.mjs`**: `github`, `readFile`, `branch`;
- **`clean.mjs`**: checking input: `point`, `text`, `httpsUrl`, `plainName`, `cleanAreas`, `sameJson`;
- **`live.mjs`**: the list of what's current: `isLive`, `rebuildFor`, `rememberCommit`, `currentList`;
- **`regions.mjs`**: `readRegions`, `writeRegions` (the list in `regions.js`).

| Function | Body | What it does |
|---|---|---|
| `dm-login` | `{ password }` | → `{ session, expires }`. Wrong password: 5-minute lock. |
| `live` | `GET`; `?file=…&v=…` | Anyone: which versions are current, or one of those files. |
| `dm-notes` | `{ world }` | → `{ notes, hidden, factions, encounterNotes }`: the world's private data. |
| `upload-places` | `{ world, places, dmNotes, privateIncluded }` | Checks every place; public ones → `places.json`, hidden ones → `hidden-places.json`, notes → `dm-notes.json`. Only changed files are committed. |
| `location-image` | `{ world, place, action: "upload" \| "remove", image? }` | One place's location map picture. |
| `party` | `{ world, party, portraits }` | `party.json` and uploaded portraits; unused portraits are removed. |
| `factions` | `{ world, factions, privateIncluded }` | Public → `factions.json`, secret → `hidden-factions.json`. |
| `fog` | `{ world, fogs }` | `fog.json`. |
| `styles` | `{ key, colours }`, or `{ action, … }`: `create`, `rename`, `remove`, `order`, `default` | `styles.js`, and the colours from before in `styles-history.json`. |
| `encounters` | `{ world, chapters, encounters, pictures, notes, privateIncluded }` | `encounters.json`, uploaded pictures (unused ones removed) and `encounter-notes.json`. |
| `upload-history` | `{ world, history, docxBase64? }` | `history.json` and the Word file. |
| `manage-regions` | `{ action, … }` | `create`, `rename`, `map` (with `rescale`), `scale`, `delete`; `picture` sends a map in pieces before `create` or `map`. |

On `manage-regions`:
- **rename** moves the world's folder and its private files;
- **map with `rescale`** stretches places, hidden places, the party, encounters,
  factions, fog and the scale to the new map size;
- **delete** keeps the Word history and archives the private data in
  `Documents/<World>/Deleted <date>/`, so a new world given the same name starts empty.

## Setup

Netlify → Site configuration → Environment variables:

| Variable | Value |
|---|---|
| `UPLOAD_PASSWORD` | The DM's password (DM login) |
| `GITHUB_TOKEN` | A fine-grained GitHub token for this repo with **Contents: read and write** |
| `GITHUB_REPO` | `Cilviper1/Morthia_Website` |
| `GITHUB_BRANCH` | `main` (optional; the default) |
| `SESSION_SECRET` | Optional: any long random text, used to sign DM sessions. Change it to log every device out without changing the password. |

Netlify Functions accept requests up to 6 MB, so location pictures and portraits are made
smaller in the browser first. World maps keep their full size: they're sent in pieces that
the function joins (files over 16 MB are first saved again as WebP, a little more
compressed), with the lighter copies shown when zoomed out. If the site's address changes, update `og:image` in `index.html`,
`world/`, `explore/` and `history/` (the link preview picture).

## Working on the site

Serve the folder with any local web server, e.g. `python3 -m http.server`, and open
`http://localhost:8000/`. The public pages work locally. DM login and publishing need
the Netlify Functions, so they only work on Netlify (or with `netlify dev`).

**Conventions** (so the code stays consistent):
- Every file starts with a comment saying what it is, what it uses and what it
  provides; public functions have a comment above them.
- Text from data files is set with `textContent` / `makeEl`, never `innerHTML`.
- Every DM action goes through `DMAuth.post` and `DMAuth.actionForm`; every function
  is made with `dmFunction` and checks its input again.
- Map buttons are icon-only (white line icons from `regions.js`) with a `hoverLabel`.
- Future work is marked `PLANNED:` in the code, listed below.

## Known limitations

- A **DM-only world** (`dmOnly` in `regions.js`) is left out of the site's pages for visitors, but
  its files aren't private. Turning it on or off means editing `regions.js`.
- A hidden place's **location map** picture is a public file (anyone who guesses its
  address can open it). Add it when the place is revealed if the picture is a spoiler.
- **Fog** only hides things on screen. The map picture and `places.json` are public
  files, so anything truly secret belongs in a hidden place.
- New **maps**, **location maps**, the map **scale** and a history's **Word file** still wait for
  Netlify to rebuild the site, a minute or two.
- A world added in Manage regions has no Word history file until one is uploaded.

## Planned features

Marked `PLANNED:` in the code where they would go:

| Idea | Where |
|---|---|
| Keep hidden places' location maps private until revealed | `netlify/functions/location-image.mjs` |
| One index of location map pictures instead of trying each file type | `regions.js` (`findLocationMap`) |
| A starter Word history for a new world | `netlify/functions/manage-regions.mjs` |
| Undo for Delete in the editor | `editor/editor.js` |
| Separate logins (co-DMs) | `dm-login.js` |
| A link to one encounter (`?encounter=3`) | `world/encounters.js` |
| Integrity check for Leaflet.draw | `editor/index.html` |
| The faint world-map picture behind the header (file missing) | `style.css` |
