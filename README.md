# Nova-Breach
Nova breach is a game where you must defend your base from waves of incoming enemies.

## Running the tests

Run `node --test` from the repository root with Node.js 22.7 or later. No
package installation is needed.

## Releasing an update

Players automatically receive new updates — no cache clearing needed. The game
checks the served `version.json` on load, every minute, and whenever the tab
becomes visible again. If a newer version exists, the page reloads with the new
code **only while the player is on the main menu** (never mid-game).

To ship an update, bump the version in all three places (keep them identical):

1. `src/version.js` — `GAME_VERSION`
2. `version.json` — `"version"`
3. `index.html` — the `<meta name="game-version">` tag and the `?v=` query
   string on `style.css`

The `?v=` query string is a cache-buster: changing it makes browsers fetch
the new stylesheet instead of the cached one.

⚠️ Do **not** put a `?v=` query string on the `src/main.js` script tag (and
keep its closing `</script>` tag!). Several modules circularly import
`../main.js` by its plain path; a query string would make the browser load
`main.js` as a second module instance, double-binding every button handler
(toggle buttons like Pause then appear dead). The update reload's `?v=` page
URL plus the CDN's short cache lifetime are what deliver fresh `main.js`.
