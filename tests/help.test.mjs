import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';

class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...names) { names.forEach((name) => this.values.add(name)); }
    remove(...names) { names.forEach((name) => this.values.delete(name)); }
    toggle(name, force) {
        const enabled = force === undefined ? !this.values.has(name) : Boolean(force);
        if (enabled) this.values.add(name); else this.values.delete(name);
        return enabled;
    }
    contains(name) { return this.values.has(name); }
}

class FakeElement {
    constructor() {
        this.classList = new FakeClassList();
        this.style = {};
        this.checked = false;
        this.textContent = '';
    }
    addEventListener() {}
    querySelector() { return null; }
    setAttribute() {}
    focus() {}
    contains() { return false; }
}

const elements = new Map();
const canvas = { style: {}, getContext: () => ({}) };
function elementFor(id) {
    if (!elements.has(id)) elements.set(id, new FakeElement());
    return elements.get(id);
}

globalThis.window = {
    innerWidth: 900,
    innerHeight: 700,
    addEventListener() {},
    matchMedia: () => ({ matches: false })
};
globalThis.document = {
    readyState: 'loading',
    body: new FakeElement(),
    activeElement: null,
    getElementById: (id) => id === 'gameCanvas' ? canvas : elementFor(id),
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => []
};
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key) => store.has(key) ? store.get(key) : null,
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); }
    }
});
globalThis.location = { search: '' };
mock.method(globalThis, 'setTimeout', () => 0);
mock.method(globalThis, 'setInterval', () => 0);
after(() => mock.restoreAll());

const {
    applyHelpButtonVisibility,
    hideTutorialHint,
    isHelpButtonVisible,
    resetTutorialHints,
    setHelpButtonVisible,
    showTutorialHint
} = await import('../src/main.js');

test('the Comment jouer shortcuts can be hidden and immediately restored', () => {
    const mainButton = elementFor('open-help-btn');
    const pauseButton = elementFor('pause-help-btn');
    const setting = elementFor('show-help-button-setting');
    const status = elementFor('help-visibility-status');

    assert.equal(isHelpButtonVisible(), true);
    setHelpButtonVisible(false);
    assert.equal(isHelpButtonVisible(), false);
    assert.equal(mainButton.classList.contains('hidden'), true);
    assert.equal(pauseButton.classList.contains('hidden'), true);
    assert.equal(setting.checked, false);
    assert.match(status.textContent, /masqué/);

    setHelpButtonVisible(true);
    assert.equal(isHelpButtonVisible(), true);
    assert.equal(mainButton.classList.contains('hidden'), false);
    assert.equal(pauseButton.classList.contains('hidden'), false);
    assert.equal(setting.checked, true);
    assert.match(status.textContent, /visible/);

    applyHelpButtonVisibility(false);
    assert.equal(mainButton.classList.contains('hidden'), true);
    assert.equal(pauseButton.classList.contains('hidden'), true);
});

test('contextual tutorial hints are shown once until reset', () => {
    const hint = elementFor('tutorial-hint');
    const text = elementFor('tutorial-hint-text');
    hint.classList.add('hidden');

    assert.equal(showTutorialHint('capsule', '◎', 'Tirez dans la capsule.'), true);
    assert.equal(hint.classList.contains('hidden'), false);
    assert.equal(text.textContent, 'Tirez dans la capsule.');
    assert.equal(showTutorialHint('capsule', '◎', 'Ne doit pas réapparaître.'), false);
    assert.equal(text.textContent, 'Tirez dans la capsule.');

    resetTutorialHints();
    assert.equal(hint.classList.contains('hidden'), true);
    assert.equal(showTutorialHint('capsule', '◎', 'Tirez dans la capsule.'), true);
    hideTutorialHint();
});
