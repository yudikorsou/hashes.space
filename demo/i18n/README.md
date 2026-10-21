# Translations (parked)

The site currently uses the browser's own translation (Google Translate in Chrome, Translate in Edge). The home-page-only
offer is set up by the small script in the `<head>` of `hashes-space-live-demo.html`.

Everything for the site's own language button is kept here but is **not part of the built page**:

- `<code>.json`, `extra/`, `extra2/`, `fixes/`: the dictionaries (English text -> translation) for 48 languages.
- `engine.js`: the language switch and the pop-up picker (spinning globe + search).
- `parked/language-button.css` and `parked/language-button.html`: the button next to Themes and the pop-up's styling.
- `parked/translations-block.html`: dictionaries + engine as one block (made by `python3 build_i18n.py`).

To bring the language button back: run `python3 build_i18n.py`, paste `parked/language-button.css` into the CSS of
`../mempool-space.part.html` (above the `.themes` rules), put `parked/language-button.html` before `<div class="themes">`
inside `<div class="topright">`, put `parked/translations-block.html` at the end of the JS section of that file, rebuild
`mempool.html`, and remove the `translate="no"` handling if the browser offer should not appear over the site's languages
(`engine.js` already does that).
