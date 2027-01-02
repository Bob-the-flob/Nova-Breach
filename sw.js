// Nova Breach offline app shell and update worker.
// Bump CACHE_VERSION with every game release so a new precache is installed.
const CACHE_PREFIX = 'nova-breach-';
const CACHE_VERSION = '1.9.0';
const CACHE_NAME = `${CACHE_PREFIX}v${CACHE_VERSION}`;
const SKIP_WAITING_MESSAGE = 'nova-breach:skip-waiting';

// Keep this list in sync with the game's static imports. tests/pwa.test.mjs
// checks that every JavaScript module under src/ is included.
const APP_SHELL = [
    './',
    './index.html',
    './style.css',
    './manifest.json',
    './icon.svg',
    './icon-192.png',
    './icon-512.png',
    './icon-180.png',
    './icon-maskable-512.png',
    './src/main.js',
    './src/pwa.js',
    './src/update.js',
    './src/version.js',
    './src/state.js',
    './src/audio.js',
    './src/aim.js',
    './src/elite.js',
    './src/sapeur.js',
    './src/config.js',
    './src/bosses/Boss.js',
    './src/bosses/Cadran.js',
    './src/bosses/Destrier.js',
    './src/bosses/Ensemble.js',
    './src/bosses/Ruche.js',
    './src/entities/Bullet.js',
    './src/entities/Invader.js',
    './src/entities/Player.js',
    './src/entities/PowerUp.js',
    './src/help-sprites.js',
    './src/fx/Particle.js',
    './src/fx/Shockwave.js'
];

function absoluteURL(path) {
    return new URL(path, self.registration.scope).href;
}

const INDEX_URL = absoluteURL('./index.html');
const ROOT_URL = absoluteURL('./');

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(APP_SHELL.map(path => new Request(absoluteURL(path), { cache: 'reload' })));
        // The first worker can activate immediately. Updates to an existing
        // installation wait until the game requests activation at the menu.
        if (!self.registration.active) await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys
            .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data?.type === SKIP_WAITING_MESSAGE) {
        event.waitUntil(self.skipWaiting());
    }
});

async function cachedResponse(cache, request, navigation) {
    if (navigation) {
        return await cache.match(INDEX_URL) || await cache.match(ROOT_URL);
    }
    // Query strings are used by the update reload and the stylesheet. They
    // must not prevent an offline fallback to the precached file.
    return await cache.match(request, { ignoreSearch: true });
}

async function networkFirst(request) {
    const cache = await caches.open(CACHE_NAME);
    const navigation = request.mode === 'navigate';
    let response;

    try {
        // no-cache forces revalidation instead of allowing the HTTP cache to
        // pin an old HTML or ES module while the player is online.
        response = await fetch(request, { cache: 'no-cache' });
    } catch (error) {
        const cached = await cachedResponse(cache, request, navigation);
        if (cached) return cached;
        throw error;
    }

    if (response.ok) {
        // Always store navigations under the canonical index URL, including
        // requests carrying the update checker's ?v= parameter.
        const cacheKey = navigation ? INDEX_URL : request;
        try {
            await cache.put(cacheKey, response.clone());
        } catch {
            // A cache quota/Vary failure must not hide a valid network response.
        }
        return response;
    }

    const cached = await cachedResponse(cache, request, navigation);
    return cached || response;
}

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // The update checker must always see the served version, including when
    // the app is installed and controlled by a service worker.
    if (url.pathname.endsWith('/version.json')) {
        event.respondWith(fetch(request, { cache: 'no-store' }));
        return;
    }

    // Network-first is intentional for the current unversioned ES modules.
    // It provides fresh updates online and a complete cached app offline.
    event.respondWith(networkFirst(request));
});
