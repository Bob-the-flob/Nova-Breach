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
