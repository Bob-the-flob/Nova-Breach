// src/update.js
// Automatic updates for web players: the game periodically compares the
// version served by the server (version.json, fetched with no-store so it
// is never served from cache) against the running GAME_VERSION. When a
// newer version exists, the page reloads with a cache-busting "?v=" query
// string so the browser fetches the fresh index.html and the cache-busted
// assets. The reload is only ever applied while the player is on the main
// menu — never mid-game — so a run is never interrupted.
import { GameState, state } from './state.js';
import { GAME_VERSION } from './version.js';

const UPDATE_CHECK_INTERVAL_MS = 60_000;
const RELOAD_ATTEMPT_KEY = 'neon_invaders_update_reload_attempt';
let pendingVersion = null;

// True only when the player is on the main menu with no other overlay
// (settings, developer, pre-game wizard) open.
function isOnMainMenu() {
    if (state.current !== GameState.MENU) return false;
    const startScreen = document.getElementById('start-screen');
    if (!startScreen || startScreen.classList.contains('hidden')) return false;
    const overlays = ['settings-screen', 'developer-screen', 'pregame-screen', 'pause-screen', 'levelup-screen', 'gameover-screen', 'victory-screen'];
    return overlays.every((id) => document.getElementById(id)?.classList.contains('hidden'));
}

// Compare dot-separated numeric versions ("1.10.0" > "1.9.0").
function isNewerVersion(latest, running) {
    const latestParts = String(latest).split('.').map(Number);
    const runningParts = String(running).split('.').map(Number);
    const length = Math.max(latestParts.length, runningParts.length);
    for (let i = 0; i < length; i++) {
        const a = latestParts[i] || 0;
        const b = runningParts[i] || 0;
        if (a !== b) return a > b;
    }
    return false;
}

function applyUpdateIfReady() {
    if (!pendingVersion || !isOnMainMenu()) return;
    // Guard against reload loops if assets somehow did not refresh.
    if (sessionStorage.getItem(RELOAD_ATTEMPT_KEY) === pendingVersion) return;
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, pendingVersion);
    // The "?v=" query string makes the browser fetch a fresh index.html
    // (and, through its cache-busted asset URLs, the new game code).
    location.href = `${location.pathname}?v=${encodeURIComponent(pendingVersion)}`;
}

export async function checkForUpdate() {
    try {
        const response = await fetch(`version.json?nocache=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        const latest = typeof data?.version === 'string' ? data.version : null;
        if (latest && isNewerVersion(latest, GAME_VERSION)) {
            pendingVersion = latest;
            applyUpdateIfReady();
        }
    } catch (error) {
        // Offline or version file unreachable: keep playing the current version.
        console.warn('Update check failed.', error);
    }
}

export function startUpdateChecks() {
    // The update reload leaves a "?v=" cache-busting query string in the
    // URL; strip it now that the new version is running.
    if (new URLSearchParams(location.search).has('v')) {
        history.replaceState(null, '', location.pathname + location.hash);
    }
    setTimeout(checkForUpdate, 1000);
    setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
    });
}
