// src/update.js
// Automatic updates for web and installed PWA players. The game compares the
// served version.json against the running GAME_VERSION. When a newer version
// exists, it reloads with a cache-busting "?v=" query string. A waiting service
// worker is activated first when possible; the worker uses network-first
// caching so the reload also receives fresh, unversioned ES modules.
// Reloads are only applied while the player is on the main menu — never
// mid-game — so a run is never interrupted.
import { GameState, state } from './state.js';
import { GAME_VERSION } from './version.js';
import { activatePWAUpdate, checkForPWAUpdate, registerPWA } from './pwa.js';

const UPDATE_CHECK_INTERVAL_MS = 60_000;
const RELOAD_ATTEMPT_KEY = 'neon_invaders_update_reload_attempt';
let pendingVersion = null;
let updateInProgress = false;

// True only when the player is on the main menu with no other overlay
// (settings, developer, pre-game wizard) open.
function isOnMainMenu() {
    if (state.current !== GameState.MENU) return false;
    const startScreen = document.getElementById('start-screen');
    if (!startScreen || startScreen.classList.contains('hidden')) return false;
    const overlays = ['settings-screen', 'help-screen', 'developer-screen', 'pregame-screen', 'pause-screen', 'levelup-screen', 'gameover-screen', 'victory-screen'];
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

function reloadWithVersion(version) {
    // The player may have started a run while an asynchronous worker update
    // was in progress. Never reload them out of that run.
    if (!isOnMainMenu()) return false;
    if (sessionStorage.getItem(RELOAD_ATTEMPT_KEY) === version) return false;
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, version);
    location.href = `${location.pathname}?v=${encodeURIComponent(version)}`;
    return true;
}

async function applyUpdateIfReady() {
    const version = pendingVersion;
    if (!version || !isOnMainMenu() || updateInProgress) return;
    updateInProgress = true;

    try {
        const waitingWorker = await checkForPWAUpdate();
        if (!isOnMainMenu()) return;

        if (waitingWorker) {
            const activated = await activatePWAUpdate(waitingWorker);
            if (!isOnMainMenu()) return;
            if (activated) {
                reloadWithVersion(version);
                return;
            }
        }

        // No service worker (or an activation timeout): the normal reload is
        // still safe because the worker is network-first when one exists.
        reloadWithVersion(version);
    } catch (error) {
        console.warn('Unable to prepare the game update.', error);
        reloadWithVersion(version);
    } finally {
        updateInProgress = false;
    }
}

export async function checkForUpdate() {
    try {
        const response = await fetch(`version.json?nocache=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        const latest = typeof data?.version === 'string' ? data.version : null;
        if (latest && isNewerVersion(latest, GAME_VERSION)) {
            pendingVersion = latest;
            await applyUpdateIfReady();
        }
    } catch (error) {
        // Offline or version file unreachable: keep playing the current version.
        console.warn('Update check failed.', error);
    }
}

export function startUpdateChecks() {
    // Register without blocking game startup. Unsupported/insecure contexts
    // simply continue with the original browser update mechanism.
    registerPWA();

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
