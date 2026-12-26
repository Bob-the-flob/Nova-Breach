import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

let moduleCounter = 0;

function fakeElement() {
    const classes = new Set(['hidden']);
    const listeners = {};
    return {
        listeners,
        attributes: {},
        hidden: true,
        classList: {
            contains: name => classes.has(name),
            toggle(name, force) {
                if (force) classes.add(name);
                else classes.delete(name);
            }
        },
        setAttribute(name, value) {
            this.attributes[name] = value;
        },
        addEventListener(type, listener) {
            listeners[type] = listener;
        }
    };
}

async function setupInstallButton(t, { standalone = false } = {}) {
    const windowListeners = {};
    const button = fakeElement();
    const help = fakeElement();
    const document = {
        getElementById(id) {
            if (id === 'install-app-btn') return button;
            if (id === 'install-help') return help;
            return null;
        }
    };
    const window = {
        addEventListener(type, listener) {
            windowListeners[type] = listener;
        },
        matchMedia: () => ({ matches: standalone })
    };
    const navigator = { standalone: false };
    const names = ['window', 'document', 'navigator'];
    const previous = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    for (const [name, value] of [['window', window], ['document', document], ['navigator', navigator]]) {
        Object.defineProperty(globalThis, name, { configurable: true, value });
    }
    t.after(() => {
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete globalThis[name];
        }
    });

    const pwa = await import(`../src/pwa.js?install-test=${++moduleCounter}`);
    pwa.initInstallButton();
    return { button, help, windowListeners };
}

function fakePrompt(outcome) {
    return {
        prevented: false,
        promptCalls: 0,
        preventDefault() {
            this.prevented = true;
        },
        async prompt() {
            this.promptCalls++;
        },
        userChoice: Promise.resolve({ outcome })
    };
}

test('install button appears for an eligible browser and remains available after dismissal', async t => {
    const { button, help, windowListeners } = await setupInstallButton(t);
    assert.ok(button.classList.contains('hidden'));

    const prompt = fakePrompt('dismissed');
    windowListeners.beforeinstallprompt(prompt);
    assert.ok(prompt.prevented);
    assert.ok(!button.classList.contains('hidden'));
    assert.equal(help.hidden, true);

    await button.listeners.click();
    assert.equal(prompt.promptCalls, 1);
    assert.ok(!button.classList.contains('hidden'));
    assert.equal(help.hidden, false);

    windowListeners.appinstalled();
    assert.ok(button.classList.contains('hidden'));
    assert.equal(help.hidden, true);
});

test('accepted installation and standalone mode keep the install button hidden', async t => {
    const accepted = await setupInstallButton(t);
    const prompt = fakePrompt('accepted');
    accepted.windowListeners.beforeinstallprompt(prompt);
    await accepted.button.listeners.click();
    assert.equal(prompt.promptCalls, 1);
    assert.ok(accepted.button.classList.contains('hidden'));

    const standalone = await setupInstallButton(t, { standalone: true });
    standalone.windowListeners.beforeinstallprompt(fakePrompt('accepted'));
    assert.ok(standalone.button.classList.contains('hidden'));
});

test('the main menu includes initially hidden install controls', async () => {
    const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /id="install-app-btn"[^>]*class="btn-secondary hidden"|class="btn-secondary hidden"[^>]*id="install-app-btn"/);
    assert.match(html, /id="install-help"[^>]*hidden/);
});
