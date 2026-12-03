# Web page

The public tracker at https://deltayeet.net/nasaprocurement/.

- `index.html`, `app.js`, `glossary.js`, `style.css`: the single-page report (Chart.js and Leaflet from cdnjs).
- `api.php`: read-only JSON API over the bot's database (`contracts`, `opp_meta`, `opps`, `opp` actions).
  It reads a SELECT-only database login from `/etc/nasaprocurement-web.ini` (`DB_HOST`, `DB_USER`,
  `DB_PASS`, `DB_NAME`), never the bot's `config.ini`.

Deploy by copying these files to the web root. Bump the `?v=` query on `style.css` / `app.js` in
`index.html` when either changes so browsers fetch the new copy.
