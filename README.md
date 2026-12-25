# Nova-Breach
Nova breach is a game where you must defend your base from waves of incoming enemies.

## Releasing an update

Players automatically receive new updates — no cache clearing needed. The game
checks the served `version.json` on load, every minute, and whenever the tab
becomes visible again. If a newer version exists, the page reloads with the new
code **only while the player is on the main menu** (never mid-game).

To ship an update, bump the version in all three places (keep them identical):

1. `src/version.js` — `GAME_VERSION`
2. `version.json` — `"version"`
3. `index.html` — the `<meta name="game-version">` tag and the `?v=` query
   strings on `style.css` and `src/main.js`

The `?v=` query strings are cache-busters: changing them makes browsers fetch
the new files instead of the cached ones.
