// No browser needed: exercise googleMeetPrompt and the event dialog's
// Google Meet prompt wiring directly from calendar.js with an in-memory DOM.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.css'), 'utf8');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cs) => cs.forEach(c => set.add(c)),
    remove: (...cs) => cs.forEach(c => set.delete(c)),
    contains: c => set.has(c),
    toggle: (c, force) => (force === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (force ? (set.add(c), true) : (set.delete(c), false))),
  };
}

function makeElement(id, initialClasses = []) {
  const listeners = new Map();
  const children = [];
  const el = {
    id,
    value: '',
    disabled: false,
    open: false,
    hidden: false,
    checked: false,
    href: '',
    children,
    classList: makeClassList(initialClasses),
    scrolled: 0,
    _text: '',
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); children.length = 0; },
    appendChild(child) { children.push(child); return child; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, extra = {}) {
      const ev = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (const fn of listeners.get(type) || []) fn.call(this, ev);
      if (type === 'click' && typeof this.onclick === 'function') this.onclick.call(this, ev);
      return ev;
    },
    scrollIntoView() { this.scrolled++; },
    querySelector(sel) {
      if (sel === 'option[value="keep"]') {
        if (!this._keepOpt) this._keepOpt = { hidden: true };
        return this._keepOpt;
      }
      return null;
    },
  };
  return el;
}

function createHarness(opts = {}) {
  const elements = new Map();
  const getEl = id => {
    if (!elements.has(id)) {
      const initial = (id === 'f-call-prompt' || id === 'f-call-connect') ? ['hidden'] : [];
      elements.set(id, makeElement(id, initial));
    }
    return elements.get(id);
  };

  let settingsOpened = 0;
  let googleJsonCalls = 0;
  let savedPokes = 0;
  const googleJsonResponse = opts.googleJson || (() => Promise.resolve({ connected: false, client_id: '', linked: {} }));

  const context = vm.createContext({
    Intl, Date, Math, Promise, console, URL, URLSearchParams,
    location: { origin: 'https://ship.example', search: '', hash: '', href: 'https://ship.example/apps/calendar' },
    window: { addEventListener() {} },
    document: {
      getElementById: getEl,
      createElement(tag) { return makeElement(tag); },
      querySelector() { return null; },
    },
    openSettings() { settingsOpened++; },
    fetch(url) {
      if (url === '/apps/calendar/google.json') {
        googleJsonCalls++;
        return Promise.resolve({ ok: true, status: 200, json: () => googleJsonResponse() });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    },
    poke() { savedPokes++; },
    parseTags: () => [],
    guestText: () => '',
    cat: 'timed',
    editCtx: null,
    googleSettings: opts.googleSettings !== undefined ? opts.googleSettings : null,
  });

  // Load pure helpers from the top of calendar.js (includes googleMeetPrompt, CALS, etc.)
  vm.runInContext(source.slice(0, source.indexOf('// ---- shared chrome')), context);
  context.CALS = opts.cals || { default: { id: 'default', name: 'Personal', kind: 'local', readonly: false, color: '#4a6a8a' } };
  context.hex6 = c => c || '#4a6a8a';

  // Load loadGoogleStatus and openGoogleSettings directly from calendar.js
  const statusStart = source.indexOf('var googleStatusPending = null;');
  const statusEnd = source.indexOf('// the conflict log');
  vm.runInContext(source.slice(statusStart, statusEnd), context);

  const openGoogleStart = source.indexOf('function openGoogleSettings()');
  const openGoogleEnd = source.indexOf("if (new URLSearchParams(location.search).get('google')");
  vm.runInContext(source.slice(openGoogleStart, openGoogleEnd), context);

  // Load the modal fCal/fCall prompt wiring directly from calendar.js
  const modalCallStart = source.indexOf('var colorTouched = false;');
  const modalCallEnd = source.indexOf('// the priority select:');
  vm.runInContext(source.slice(modalCallStart, modalCallEnd), context);

  // Load fSave.onclick directly from calendar.js
  const saveStart = source.indexOf('var fSave = document.getElementById(\'f-save\');');
  const saveEnd = source.indexOf('var tags = parseTags(');
  vm.runInContext(source.slice(saveStart, saveEnd) + '};\n', context);

  getEl('f-cal').value = opts.selectedCal || 'default';
  getEl('f-name').value = 'Team Sync';
  return {
    context,
    el: getEl,
    stats: () => ({ settingsOpened, googleJsonCalls, savedPokes }),
  };
}

const settled = () => new Promise(resolve => setImmediate(resolve));

// ---- pure googleMeetPrompt tests ----

test('googleMeetPrompt prompts to connect when Google account is disconnected', () => {
  const { context } = createHarness();
  const localCals = { default: { id: 'default', kind: 'local', readonly: false } };
  const p = context.googleMeetPrompt('timed', 'meet', 'default', localCals, { connected: false });
  assert.equal(p.kind, 'connect');
  assert.match(p.text, /connected Google account/i);
  assert.equal(p.action, 'Connect Google account');
});

test('googleMeetPrompt prompts to connect even on a previously linked Google calendar after disconnect', () => {
  const { context } = createHarness();
  const cals = { g1: { id: 'g1', kind: 'google', readonly: false } };
  const p = context.googleMeetPrompt('timed', 'meet', 'g1', cals, { connected: false });
  assert.equal(p.kind, 'connect');
  assert.equal(p.action, 'Connect Google account');
});

test('googleMeetPrompt prompts to connect immediately when status has not loaded and no Google calendar exists', () => {
  const { context } = createHarness();
  const localCals = { default: { id: 'default', kind: 'local', readonly: false } };
  const p = context.googleMeetPrompt('timed', 'meet', 'default', localCals, null);
  assert.equal(p.kind, 'connect');
  assert.equal(p.action, 'Connect Google account');
});

test('googleMeetPrompt prompts to link a calendar when Google is connected but no writable Google calendar is linked', () => {
  const { context } = createHarness();
  const cals = {
    default: { id: 'default', kind: 'local', readonly: false },
    gro: { id: 'gro', kind: 'google', readonly: true },
  };
  const p = context.googleMeetPrompt('timed', 'meet', 'default', cals, { connected: true });
  assert.equal(p.kind, 'link');
  assert.match(p.text, /linked Google calendar/i);
  assert.equal(p.action, 'Link a Google calendar');
});

test('googleMeetPrompt hints to pick a linked Google calendar when connected and local calendar is selected', () => {
  const { context } = createHarness();
  const cals = {
    default: { id: 'default', kind: 'local', readonly: false },
    g1: { id: 'g1', kind: 'google', readonly: false },
  };
  const p = context.googleMeetPrompt('timed', 'meet', 'default', cals, { connected: true });
  assert.equal(p.kind, 'pick-cal');
  assert.equal(p.action, '');
});

test('googleMeetPrompt returns null when connected and a writable Google calendar is selected', () => {
  const { context } = createHarness();
  const cals = {
    default: { id: 'default', kind: 'local', readonly: false },
    g1: { id: 'g1', kind: 'google', readonly: false },
  };
  assert.equal(context.googleMeetPrompt('timed', 'meet', 'g1', cals, { connected: true }), null);
});

test('googleMeetPrompt returns null for non-Meet calls or non-timed categories', () => {
  const { context } = createHarness();
  const localCals = { default: { id: 'default', kind: 'local', readonly: false } };
  for (const call of ['', 'talon', 'keep']) {
    assert.equal(context.googleMeetPrompt('timed', call, 'default', localCals, { connected: false }), null);
  }
  for (const cat of ['allday', 'date', 'todo']) {
    assert.equal(context.googleMeetPrompt(cat, 'meet', 'default', localCals, { connected: false }), null);
  }
});

// ---- DOM interaction tests ----

test('selecting Google Meet without a connected Google account displays prompt and link into Google setup', () => {
  const h = createHarness({ googleSettings: { connected: false, client_id: '' } });
  const fCall = h.el('f-call');
  const prompt = h.el('f-call-prompt');
  const text = h.el('f-call-prompt-text');
  const link = h.el('f-call-connect');

  assert.equal(prompt.classList.contains('hidden'), true);

  fCall.value = 'meet';
  fCall.dispatch('change');

  assert.equal(prompt.classList.contains('hidden'), false);
  assert.match(text.textContent, /connected Google account/i);
  assert.equal(link.classList.contains('hidden'), false);
  assert.equal(link.textContent, 'Connect Google account');

  // Clicking the link opens the Google integration setup flow
  const clickEvent = link.dispatch('click');
  assert.equal(clickEvent.defaultPrevented, true);
  assert.equal(h.stats().settingsOpened, 1);
  assert.equal(h.el('google-sect').open, true);
  assert.equal(h.el('google-setup').open, true);
  assert.equal(h.el('google-sect').scrolled, 1);

  // Switching back to None hides the prompt
  fCall.value = '';
  fCall.dispatch('change');
  assert.equal(prompt.classList.contains('hidden'), true);
});

test('clicking 1-click Add Google Meet button without connected Google account displays prompt and opens Google setup', () => {
  const h = createHarness({ googleSettings: { connected: false, client_id: '' } });
  const meetBtn = h.el('f-call-meet');
  const prompt = h.el('f-call-prompt');
  const text = h.el('f-call-prompt-text');
  const link = h.el('f-call-connect');

  assert.equal(prompt.classList.contains('hidden'), true);
  meetBtn.dispatch('click');

  assert.equal(h.el('f-call').value, '');
  assert.equal(prompt.classList.contains('hidden'), false);
  assert.match(text.textContent, /connected Google account/i);
  assert.equal(link.classList.contains('hidden'), false);
  assert.equal(link.textContent, 'Connect Google account');

  const clickEvent = link.dispatch('click');
  assert.equal(clickEvent.defaultPrevented, true);
  assert.equal(h.stats().settingsOpened, 1);
  assert.equal(h.el('google-sect').open, true);

  // Clicking Add Trunk call dismisses the Meet prompt
  h.el('f-call-talon').dispatch('click');
  assert.equal(h.el('f-call').value, 'talon');
  assert.equal(prompt.classList.contains('hidden'), true);
});

test('opening Google setup keeps OAuth instructions collapsed when a client_id is already saved', () => {
  const h = createHarness({ googleSettings: { connected: false, client_id: '123.apps.googleusercontent.com' } });
  h.el('f-call').value = 'meet';
  h.el('f-call').dispatch('change');
  h.el('f-call-connect').dispatch('click');
  assert.equal(h.el('google-sect').open, true);
  assert.equal(h.el('google-setup').open, false);
});

test('selecting Google Meet fetches /google.json lazily if status has not loaded and updates the prompt', async () => {
  const h = createHarness({
    googleSettings: null,
    googleJson: () => Promise.resolve({ connected: true, client_id: '123.apps.googleusercontent.com', linked: {} }),
  });
  h.el('f-call').value = 'meet';
  h.el('f-call').dispatch('change');

  // Immediately visible before the async status fetch settles
  assert.equal(h.el('f-call-prompt').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-connect').textContent, 'Connect Google account');
  assert.equal(h.stats().googleJsonCalls, 1);

  await settled();
  // Updated to "Link a Google calendar" once /google.json confirms account is connected
  assert.equal(h.el('f-call-prompt').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-connect').textContent, 'Link a Google calendar');
});

test('switching calendar between local and linked Google updates the prompt', () => {
  const h = createHarness({
    googleSettings: { connected: true, client_id: '123.apps.googleusercontent.com' },
    cals: {
      default: { id: 'default', name: 'Personal', kind: 'local', readonly: false },
      g1: { id: 'g1', name: 'Work', kind: 'google', readonly: false },
    },
    selectedCal: 'default',
  });
  h.el('f-call').value = 'meet';
  h.el('f-call').dispatch('change');
  assert.equal(h.el('f-call-prompt').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-connect').classList.contains('hidden'), true);
  assert.match(h.el('f-call-prompt-text').textContent, /linked Google calendar below/i);

  h.el('f-cal').value = 'g1';
  h.el('f-cal').dispatch('change');
  assert.equal(h.el('f-call-prompt').classList.contains('hidden'), true);
});

test('saving Google Meet without a connected Google account shows a clickable setup link in status', () => {
  const h = createHarness({ googleSettings: { connected: false, client_id: '' } });
  h.el('f-call').value = 'meet';
  h.el('f-save').onclick();

  assert.equal(h.stats().savedPokes, 0);
  const st = h.el('f-status');
  assert.match(st.textContent, /connected Google account/i);
  assert.equal(st.children.length, 1);
  assert.equal(st.children[0].href, '#google');
  assert.equal(st.children[0].textContent, 'Connect Google account');

  const ev = st.children[0].dispatch('click');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(h.stats().settingsOpened, 1);
  assert.equal(h.el('google-sect').open, true);
});

test('HTML and CSS include the call prompt elements and stack settings above the event modal', () => {
  assert.match(html, /<select id="f-call"[\s\S]*?<div id="f-call-prompt" class="call-prompt hidden"/);
  assert.match(html, /<span id="f-call-prompt-text"><\/span>/);
  assert.match(html, /<a id="f-call-connect" href="#google" class="hidden"><\/a>/);
  assert.match(css, /\.call-prompt\.hidden\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.call-prompt a\.hidden\s*\{\s*display:\s*none;\s*\}/);
  const modalZ = Number(/#modal-back\s*\{[^}]*z-index:\s*(\d+)/.exec(css)[1]);
  const settingsZ = Number(/#settings-back\s*\{[^}]*z-index:\s*(\d+)/.exec(css)[1]);
  assert.ok(settingsZ > modalZ, `expected #settings-back z-index (${settingsZ}) > #modal-back z-index (${modalZ})`);
});
