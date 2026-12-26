// Service-worker registration and staged updates for the installable game.
// This module deliberately has no game imports: it is also safe to load in
// non-browser test environments.

const SKIP_WAITING_MESSAGE = 'nova-breach:skip-waiting';
const WORKER_INSTALL_TIMEOUT_MS = 10_000;
const WORKER_ACTIVATION_TIMEOUT_MS = 5_000;
let registrationPromise = null;

function getServiceWorkerContainer() {
    if (typeof navigator === 'undefined') return null;
    return navigator.serviceWorker || null;
}

export function registerPWA() {
    const container = getServiceWorkerContainer();
    if (!container) return Promise.resolve(null);

    if (!registrationPromise) {
        // pwa.js lives in src/, while sw.js must remain at the app root so
        // its default scope covers the whole game, including GitHub Pages
        // deployments below a repository subpath.
        const scriptURL = new URL('../sw.js', import.meta.url).href;
        registrationPromise = container.register(scriptURL, { updateViaCache: 'none' }).catch(error => {
            registrationPromise = null;
            console.warn('Service worker registration failed.', error);
            return null;
        });
    }
    return registrationPromise;
}

function waitForWorker(worker, timeoutMS) {
    if (!worker || worker.state === 'installed' || worker.state === 'redundant') {
        return Promise.resolve();
    }

    return new Promise(resolve => {
        let timer;
        const finish = () => {
            clearTimeout(timer);
            worker.removeEventListener('statechange', onStateChange);
            resolve();
        };
        const onStateChange = () => {
            if (worker.state === 'installed' || worker.state === 'redundant') finish();
        };
        worker.addEventListener('statechange', onStateChange);
        timer = setTimeout(finish, timeoutMS);
        onStateChange();
    });
}

// Ask the browser to look for a new worker and, if one is installing, give
// its precache a bounded amount of time to finish before returning.
export async function checkForPWAUpdate() {
    const registration = await registerPWA();
    if (!registration) return null;

    try {
        if (typeof registration.update === 'function') await registration.update();
    } catch (error) {
        // A failed update check must not prevent the normal version.json
        // reload fallback from running.
        console.warn('Service worker update check failed.', error);
    }

    if (registration.installing) {
        await waitForWorker(registration.installing, WORKER_INSTALL_TIMEOUT_MS);
    }
    return registration.waiting || null;
}

// Activate a waiting worker only after the game has confirmed that the
// player is on the main menu. Resolving false is a signal to use the normal
// network-first page reload fallback instead of waiting forever.
export function activatePWAUpdate(waitingWorker) {
    const container = getServiceWorkerContainer();
    if (!container || !waitingWorker || waitingWorker.state === 'redundant') {
        return Promise.resolve(false);
    }

    return new Promise(resolve => {
        let timer;
        const finish = activated => {
            clearTimeout(timer);
            container.removeEventListener('controllerchange', onControllerChange);
            resolve(activated);
        };
        const onControllerChange = () => finish(true);
        container.addEventListener('controllerchange', onControllerChange);
        timer = setTimeout(() => finish(false), WORKER_ACTIVATION_TIMEOUT_MS);
        try {
            waitingWorker.postMessage({ type: SKIP_WAITING_MESSAGE });
        } catch (error) {
            finish(false);
        }
    });
}

// ---------------------------------------------------------------------------
// Main-menu install button
// ---------------------------------------------------------------------------
let deferredInstallPrompt = null;
let installButton = null;
let installHelp = null;
let installButtonBound = false;
let installPromptDismissed = false;
let appInstalled = false;

export function isAppInstalled() {
    if (appInstalled) return true;
    if (typeof window === 'undefined') return false;

    const standalone = typeof window.matchMedia === 'function'
        && window.matchMedia('(display-mode: standalone)')?.matches;
    const iosStandalone = typeof navigator !== 'undefined' && navigator.standalone === true;
    return Boolean(standalone || iosStandalone);
}

function updateInstallButton() {
    if (typeof document === 'undefined') return;
    if (!installButton) installButton = document.getElementById('install-app-btn');
    if (!installHelp) installHelp = document.getElementById('install-help');
    if (!installButton) return;

    const installed = isAppInstalled();
    const visible = !installed && (Boolean(deferredInstallPrompt) || installPromptDismissed);
    installButton.classList.toggle('hidden', !visible);
    installButton.setAttribute('aria-hidden', String(!visible));

    // A native prompt can only be shown once. If the player dismisses it,
    // keep the button available and explain the browser-menu fallback.
    const showHelp = visible && !deferredInstallPrompt && installPromptDismissed;
    if (installHelp) installHelp.hidden = !showHelp;
}

function handleBeforeInstallPrompt(event) {
    // The browser will not show its own mini-infobar; our main-menu button
    // becomes the entry point instead.
    event.preventDefault();
    if (isAppInstalled()) {
        deferredInstallPrompt = null;
        installPromptDismissed = false;
        updateInstallButton();
        return;
    }
    deferredInstallPrompt = event;
    installPromptDismissed = false;
    updateInstallButton();
}

function handleAppInstalled() {
    appInstalled = true;
    deferredInstallPrompt = null;
    installPromptDismissed = false;
    updateInstallButton();
}

async function handleInstallClick() {
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent || isAppInstalled()) {
        updateInstallButton();
        return;
    }

    // BeforeInstallPromptEvent.prompt() is one-shot. Clear it before awaiting
    // the choice so a second click cannot invoke the same native prompt twice.
    deferredInstallPrompt = null;
    try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') {
            handleAppInstalled();
        } else {
            installPromptDismissed = true;
        }
    } catch (error) {
        installPromptDismissed = true;
        console.warn('Unable to open the install prompt.', error);
    }
    updateInstallButton();
}

export function initInstallButton() {
    if (typeof document === 'undefined') return;
    installButton = document.getElementById('install-app-btn');
    if (!installButton) return;

    if (!installButtonBound) {
        installButton.addEventListener('click', handleInstallClick);
        installButtonBound = true;
    }
    updateInstallButton();
}

// Register these listeners as soon as the PWA module is evaluated, before the
// game's DOMContentLoaded handler. This avoids missing an early browser prompt.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
}
