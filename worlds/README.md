# Worlds

Each region (world) has one folder here with everything it has. Worlds never
share files: a page for Morthia only ever reads `worlds/Morthia/`.

    worlds/Morthia/
      places.json                 every place: shape, type, leader, description, ...
      history.json                the History page's eras and events
      <map picture>               the world map (file name in regions.js, "image")
      <landing picture>           the small picture on the landing page ("thumb")
      locations/                  location maps (below)
      party.json                  the party's groups, trails and characters (editor's Party tab)
      party/                      uploaded character portraits
      encounters.json             encounters along the party's trails (editor's Encounters tab)
      encounters/                 their uploaded pictures
      factions.json               factions and kingdoms players can turn on (editor's Factions tab)
      fog.json                    areas covered in fog for players (editor's Fog tab)
      History of Morthia.docx     the Word history the History page was built from

Everything here is public. A world's private data (DM notes, hidden places, secret
factions, encounter notes) is in `Documents/<World>/` instead, which the site never serves. The
shape of each file is in the main README ("Data files").

The Manage regions page creates, renames and deletes these folders, and the
editing pages publish into them, so there's rarely a reason to edit them by hand.

## Location maps

A place's map picture goes in its world's `locations/` folder, named **exactly**
like the place (same spelling, capitals, spaces and apostrophes):

    worlds/Morthia/locations/Carran.jpg
    worlds/Askeris/locations/Ardesia.png

On a world map, clicking a place and then **Show Map** opens this picture; with
no matching file the button says "Map not available". Supported types: .png,
.jpg, .jpeg, .webp and .gif. The same place name can have a different map in
each world.

The easiest way to add, replace or remove one is the **Location Map** section at
the bottom of the Editor's Edit / Add form. A place whose name contains / or \
can't have a picture.
