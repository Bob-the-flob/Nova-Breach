import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const read = path => readFile(new URL(path, new URL('../', import.meta.url)), 'utf8');

async function javascriptFiles(directory) {
    const entries = await readdir(new URL(directory, new URL('../', import.meta.url)), { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const relative = `${directory}/${entry.name}`;
        if (entry.isDirectory()) {
            files.push(...await javascriptFiles(relative));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            files.push(relative);
        }
    }
    return files;
}

test('the manifest is installable and every declared icon exists at its declared size', async () => {
    const manifest = JSON.parse(await read('manifest.json'));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.ok(manifest.name && manifest.short_name);

    for (const icon of manifest.icons) {
        const data = await readFile(new URL(icon.src, new URL('../', import.meta.url)));
        assert.equal(data.toString('ascii', 1, 4), 'PNG');
        const [width, height] = icon.sizes.split('x').map(Number);
        assert.equal(data.readUInt32BE(16), width, `${icon.src} width`);
        assert.equal(data.readUInt32BE(20), height, `${icon.src} height`);
    }
    assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
});

test('the service worker precaches every JavaScript module needed offline', async () => {
    const worker = await read('sw.js');
    const shellMatch = worker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    assert.ok(shellMatch, 'APP_SHELL must be present');
    const shell = [...shellMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
    const modules = await javascriptFiles('src');

    for (const module of modules) {
        assert.ok(shell.includes(`./${module}`), `${module} is missing from APP_SHELL`);
    }
    for (const required of ['./index.html', './style.css', './manifest.json', './src/pwa.js']) {
        assert.ok(shell.includes(required), `${required} is missing from APP_SHELL`);
    }
    for (const path of shell) {
        if (path === './') continue;
        await readFile(new URL(path, new URL('../', import.meta.url)));
    }
});

test('all release version markers and the service-worker cache agree', async () => {
    const manifestVersion = JSON.parse(await read('version.json')).version;
    const versionModule = await read('src/version.js');
    const html = await read('index.html');
    const worker = await read('sw.js');
    const moduleVersion = versionModule.match(/GAME_VERSION = '([^']+)'/)?.[1];
    const cacheVersion = worker.match(/CACHE_VERSION = '([^']+)'/)?.[1];
    const htmlVersion = html.match(/<meta name="game-version" content="([^"]+)"/)?.[1];

    assert.ok(moduleVersion && cacheVersion && htmlVersion);
    assert.equal(moduleVersion, manifestVersion);
    assert.equal(cacheVersion, manifestVersion);
    assert.equal(htmlVersion, manifestVersion);
    assert.ok(html.includes(`style.css?v=${manifestVersion}`));
});

test('the PWA helper is safe to import without browser service-worker APIs', async () => {
    const { registerPWA } = await import('../src/pwa.js');
    assert.equal(await registerPWA(), null);
});
