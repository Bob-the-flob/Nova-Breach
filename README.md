# Nova-Breach
Nova breach is a game where you must defend your base from waves of incoming enemies.

## Running the tests

Run `node --test` from the repository root with Node.js 22.7 or later. No
package installation is needed.

## Installable and offline play

Serve the repository over HTTPS and open the game in a browser. The web app
manifest and the MK-I SCOUT Nova ship icons are in `manifest.json`, `icon.svg`,
and the PNG icon files. Use the browser's **Install app** / **Add to Home
Screen** command to install it. When the browser reports that installation is
available, the main menu also shows **INSTALLER NOVA BREACH**. The button hides
after installation or when the app is launched in standalone mode. If the native
prompt is dismissed, browser-menu instructions remain available instead.

`sw.js` precaches the complete app shell, including every JavaScript module,
so the installed game can launch offline after its first online load. Online
requests use network-first caching, with the cache as an offline fallback.
The update checker always fetches `version.json` without using the cache.

## Releasing an update

Players automatically receive new updates — no cache clearing needed. The game
checks the served `version.json` on load, every minute, and whenever the tab
becomes visible again. If a newer version exists, it activates a waiting service
worker when possible and reloads with the new code **only while the player is on
the main menu** (never mid-game). Offline players keep playing the current
version.

To ship an update, bump the version in all four places (keep them identical):

1. `src/version.js` — `GAME_VERSION`
2. `version.json` — `"version"`
3. `index.html` — the `<meta name="game-version">` tag, the `?v=` query string
   on `style.css`, and the initial menu footer text
4. `sw.js` — `CACHE_VERSION`, which creates a fresh precache

Also keep `APP_SHELL` in `sw.js` in sync when adding or removing a static file.
The PWA test checks that every JavaScript module under `src/` is precached.

The `?v=` query string on the stylesheet is a cache-buster: changing it makes
browsers fetch the new stylesheet instead of the cached one. The service
worker's network-first strategy handles the unversioned JavaScript modules.

⚠️ Do **not** put a `?v=` query string on the `src/main.js` script tag (and
keep its closing `</script>` tag!). Several modules circularly import
`../main.js` by its plain path; a query string would make the browser load
`main.js` as a second module instance, double-binding every button handler
(toggle buttons like Pause then appear dead).

For hosting, do not serve `version.json` or `sw.js` from a long-lived HTTP
cache. `index.html` and unversioned JavaScript should be revalidated online;
the service worker supplies the offline fallback.
