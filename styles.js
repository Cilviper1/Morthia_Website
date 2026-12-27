// The ready-made styles: the palettes everyone can choose from (palette.js shows them), and
// the one visitors see until they choose. The logged-in DM changes them in the Styles & Colours window, which
// rewrites this file (netlify/functions/styles.mjs) and keeps the colours from before in
// styles-history.json. What each colour is used for: the top of style.css.

window.SITE_DEFAULT_STYLE = "night";

// BEGIN STYLES
window.SITE_STYLES = {
  "sea": {
    "name": "Deep Reef",
    "tile": "#162d35",
    "background": "#4c7176",
    "text": "#ffffff",
    "gold": "#b67c00",
    "edge": "#3a5d65",
    "field": "#233d47"
  },
  "earth": {
    "name": "Earthy Hills",
    "header": "#2f2418",
    "tile": "#272522",
    "background": "#3c4737",
    "text": "#ccb57e",
    "gold": "#905d2a",
    "edge": "#66533a",
    "field": "#433523"
  },
  "fire": {
    "name": "Magmatic",
    "tile": "#2b1a15",
    "background": "#7a4c3d",
    "text": "#fff5ee",
    "gold": "#e2502c",
    "edge": "#5a3e31",
    "field": "#40261e"
  },
  "sky": {
    "name": "Sky Temple",
    "header": "#687787",
    "tile": "#6e7679",
    "background": "#7b9794",
    "text": "#ffffff",
    "gold": "#373d41",
    "edge": "#64717f",
    "field": "#6e6e6e"
  },
  "night": {
    "name": "Night Mode",
    "tile": "#10141a",
    "background": "#1f2732",
    "text": "#d9e0e8",
    "gold": "#7c90d6",
    "edge": "#394555",
    "field": "#1b222c"
  },
  "street": {
    "name": "City Streets",
    "tile": "#2a2c2f",
    "background": "#686c70",
    "text": "#ffffff",
    "gold": "#e2b13a",
    "edge": "#53575c",
    "field": "#3a3d41"
  },
  "site-1": {
    "name": "Court Wizard",
    "tile": "#192943",
    "background": "#1d2f50",
    "text": "#ffffff",
    "gold": "#532fb8",
    "edge": "#ac8a35",
    "field": "#1e3a32"
  },
  "site-2": {
    "name": "Midnight Spell",
    "tile": "#211d28",
    "background": "#50354f",
    "text": "#fbecff",
    "gold": "#2f7fb8",
    "edge": "#636192",
    "field": "#8d7694"
  }
};
// END STYLES
