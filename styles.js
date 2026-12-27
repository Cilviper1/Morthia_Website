// The ready-made styles: the palettes everyone can choose from (palette.js shows them), and
// the one visitors see until they choose. The logged-in DM changes them in the Styles & Colours window, which
// rewrites this file (netlify/functions/styles.mjs) and keeps the colours from before in
// styles-history.json. What each colour is used for: the top of style.css.

window.SITE_DEFAULT_STYLE = "sea";

// BEGIN STYLES
window.SITE_STYLES = {
  "sea": {
    "name": "Original (Coastal Sea)",
    "tile": "#162d35",
    "background": "#4c7176",
    "text": "#ffffff",
    "gold": "#b67c00",
    "edge": "#3a5d65",
    "field": "#233d47"
  },
  "earth": {
    "name": "Earthy-Green",
    "header": "#2f2418",
    "tile": "#272522",
    "background": "#3c4737",
    "text": "#ccb57e",
    "gold": "#905d2a",
    "edge": "#66533a",
    "field": "#433523"
  },
  "fire": {
    "name": "Rock and Fire",
    "tile": "#2b1a15",
    "background": "#7a4c3d",
    "text": "#fff5ee",
    "gold": "#e2502c",
    "edge": "#5a3e31",
    "field": "#40261e"
  },
  "sky": {
    "name": "Air and Skies",
    "tile": "#e8edf1",
    "background": "#a9cbe2",
    "text": "#1c2f3e",
    "gold": "#2f7fb8",
    "edge": "#94adbe",
    "field": "#d6e0e8"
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
    "name": "City Street Grey",
    "tile": "#2a2c2f",
    "background": "#686c70",
    "text": "#ffffff",
    "gold": "#e2b13a",
    "edge": "#53575c",
    "field": "#3a3d41"
  },
  "site-1": {
    "name": "Court Wizard",
    "tile": "#0f2a26",
    "background": "#1e3a32",
    "text": "#ffffff",
    "gold": "#2f7fb8",
    "edge": "#8a642f",
    "field": "#1e3a32"
  },
  "site-2": {
    "name": "Mightnight Spell",
    "tile": "#211d28",
    "background": "#50354f",
    "text": "#fbecff",
    "gold": "#2f7fb8",
    "edge": "#636192",
    "field": "#8d7694"
  }
};
// END STYLES
