// Pure helpers + in-memory DOM tests for the Google Calendar-style event
// creation and edit dialog, exercising the exact code shipped in calendar.js
// and markup in calendar.html.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../..');
const jsSource = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.js'), 'utf8');
const htmlSource = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.html'), 'utf8');

// ---- 1. Pure helpers ------------------------------------------------

const pureCtx = vm.createContext({ Intl, Date, Math });
vm.runInContext(jsSource.slice(0, jsSource.indexOf('// ---- shared chrome')), pureCtx);
const plain = x => JSON.parse(JSON.stringify(x));

test('parseHHMM and formatHHMM handle valid, invalid and wrapped times', () => {
  assert.equal(pureCtx.parseHHMM('09:30'), 570);
  assert.equal(pureCtx.parseHHMM('00:00'), 0);
  assert.equal(pureCtx.parseHHMM('23:59'), 1439);
  assert.equal(pureCtx.parseHHMM('24:00'), null);
  assert.equal(pureCtx.parseHHMM('bad'), null);
  assert.equal(pureCtx.formatHHMM(0), '00:00');
  assert.equal(pureCtx.formatHHMM(615), '10:15');
  assert.equal(pureCtx.formatHHMM(1500), '01:00');
});

test('endTimeFromStartDur computes same-day, overnight, multi-day and instant ends', () => {
  assert.deepEqual(plain(pureCtx.endTimeFromStartDur('09:00', 60)), { end: '10:00', extraDays: 0 });
  assert.deepEqual(plain(pureCtx.endTimeFromStartDur('09:00', 0)), { end: '09:00', extraDays: 0 });
  assert.deepEqual(plain(pureCtx.endTimeFromStartDur('23:30', 90)), { end: '01:00', extraDays: 1 });
  assert.deepEqual(plain(pureCtx.endTimeFromStartDur('09:00', 1500)), { end: '10:00', extraDays: 1 });
});

test('durFromStartEnd handles same-day, instant and overnight wrap', () => {
  assert.equal(pureCtx.durFromStartEnd('09:00', '10:30'), 90);
  assert.equal(pureCtx.durFromStartEnd('09:00', '09:00'), 0);
  assert.equal(pureCtx.durFromStartEnd('23:00', '01:30'), 150);
  assert.equal(pureCtx.durFromStartEnd('', '10:00'), null);
});

test('formatDurBadge formats compact human-readable durations', () => {
  assert.equal(pureCtx.formatDurBadge(0), 'Instant');
  assert.equal(pureCtx.formatDurBadge(30), '30m');
  assert.equal(pureCtx.formatDurBadge(60), '1h');
  assert.equal(pureCtx.formatDurBadge(90), '1h 30m');
  assert.equal(pureCtx.formatDurBadge(1440), '1d');
  assert.equal(pureCtx.formatDurBadge(1530), '1d 1h 30m');
});

test('all-day end date and span helpers stay synchronized', () => {
  assert.equal(pureCtx.endDateFromStartSpan('2026-10-20', 1), '2026-10-20');
  assert.equal(pureCtx.endDateFromStartSpan('2026-10-20', 3), '2026-10-22');
  assert.equal(pureCtx.endDateFromStartSpan('2026-10-30', 4), '2026-11-02');
  assert.equal(pureCtx.spanFromStartEndDates('2026-10-20', '2026-10-20'), 1);
  assert.equal(pureCtx.spanFromStartEndDates('2026-10-20', '2026-10-22'), 3);
  assert.equal(pureCtx.spanFromStartEndDates('2026-10-20', '2026-10-18'), -1);
});

test('conferenceProvider identifies Trunk/Groundwire, Google Meet, Zoom, Teams and generic links', () => {
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://ship.example/join/#abc/0123456789abcdef0123456789abcdef', '')),
    { kind: 'talon', label: 'Trunk / Groundwire call' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://ship.example/apps/trunk/call/e-1a2b', '')),
    { kind: 'talon', label: 'Trunk / Groundwire call' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://custom.example/room', 'e-1234')),
    { kind: 'talon', label: 'Trunk / Groundwire call' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://meet.google.com/abc-defg-hij', '')),
    { kind: 'meet', label: 'Google Meet' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://us02web.zoom.us/j/123456', '')),
    { kind: 'zoom', label: 'Zoom meeting' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://teams.microsoft.com/l/meetup-join/x', '')),
    { kind: 'teams', label: 'Microsoft Teams' });
  assert.deepEqual(plain(pureCtx.conferenceProvider('https://meet.example.test/x', '')),
    { kind: 'link', label: 'Video call' });
});

test('firstWritableGoogleCal returns the first non-readonly Google calendar', () => {
  assert.equal(pureCtx.firstWritableGoogleCal({ default: { kind: 'local' } }), '');
  assert.equal(pureCtx.firstWritableGoogleCal({
    default: { kind: 'local' },
    gro: { kind: 'google', readonly: true },
    gwork: { kind: 'google', readonly: false },
  }), 'gwork');
});

// ---- 2. HTML structure contract -------------------------------------

test('calendar.html contains all required legacy and redesigned modal IDs', () => {
  const requiredIds = [
    'modal-back', 'modal', 'modal-title', 'modal-close', 'edit-scope', 'f-name', 'cat-seg',
    'f-due', 'f-pri', 'f-done', 'f-bmonth', 'f-bday', 'f-kind', 'f-date', 'f-time',
    'f-end-time', 'f-dur-btn', 'f-dur-row', 'f-dur', 'f-end-date', 'f-days-n', 'f-days-badge',
    'f-allday', 'f-zone-btn', 'f-zone-wrap', 'f-zone', 'f-days', 'f-day', 'f-ord', 'f-dow',
    'f-month', 'f-yday', 'f-period', 'f-count', 'f-until', 'f-alarms', 'f-alarm-add',
    'f-alarm-custom', 'f-alarm-min', 'f-alarm-when', 'f-alarm-at', 'f-alarm-go', 'f-alarm-ok',
    'f-call-ui', 'f-call-none', 'f-call-talon', 'f-call-meet', 'f-call-restore', 'f-call-hint',
    'f-call-card', 'f-call-provider', 'f-call-link', 'f-call-sub', 'f-call-copy', 'f-call-remove',
    'f-call', 'f-guests', 'f-guests-pills', 'f-loc', 'f-note', 'f-cal', 'f-color', 'f-tags',
    'f-status', 'f-save',
  ];
  for (const id of requiredIds) {
    assert.match(htmlSource, new RegExp(`id="${id}"`), `missing id="${id}" in calendar.html`);
  }
});

// ---- 3. Interactive modal harness -----------------------------------

class FakeClassList {
  constructor(el, initial = []) { this.el = el; this.set = new Set(initial); }
  add(...cs) { cs.forEach(c => this.set.add(c)); }
  remove(...cs) { cs.forEach(c => this.set.delete(c)); }
  contains(c) { return this.set.has(c); }
  toggle(c, force) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c); else this.set.delete(c);
    return on;
  }
}

class FakeEl {
  constructor(tag, opts = {}) {
    this.tagName = tag.toUpperCase();
    this.id = opts.id || '';
    this.type = opts.type || '';
    this.name = opts.name || '';
    this._value = opts.value !== undefined ? String(opts.value) : '';
    this.checked = !!opts.checked;
    this.disabled = false;
    this.hidden = !!opts.hidden;
    this.min = opts.min !== undefined ? String(opts.min) : '';
    this.max = opts.max !== undefined ? String(opts.max) : '';
    this.textContent = opts.textContent || '';
    this.title = '';
    this.href = '';
    this.style = { display: '' };
    this.dataset = Object.assign({}, opts.dataset || {});
    this.attrs = {};
    this.classList = new FakeClassList(this, opts.classes || []);
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this._onclick = null;
    this._onchange = null;
  }
  get value() { return this._value; }
  set value(v) { this._value = v === null || v === undefined ? '' : String(v); }
  get className() { return Array.from(this.classList.set).join(' '); }
  set className(v) { this.classList = new FakeClassList(this, String(v || '').split(/\s+/).filter(Boolean)); }
  get innerHTML() { return ''; }
  set innerHTML(_v) { this.children = []; }
  get options() { return this.children.filter(c => c.tagName === 'OPTION'); }
  set onclick(fn) { this._onclick = fn; }
  get onclick() { return this._onclick; }
  set onchange(fn) { this._onchange = fn; }
  get onchange() { return this._onchange; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  dispatchEvent(ev) {
    const type = typeof ev === 'string' ? ev : ev.type;
    const eventObj = typeof ev === 'string' ? { type, target: this, preventDefault() {} } : Object.assign({ target: this, preventDefault() {} }, ev);
    if (type === 'click' && this._onclick) this._onclick.call(this, eventObj);
    if (type === 'change' && this._onchange) this._onchange.call(this, eventObj);
    for (const fn of (this.listeners[type] || [])) fn.call(this, eventObj);
  }
  click() { this.dispatchEvent('click'); }
  focus() { this._doc && (this._doc.activeElement = this); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] || null; }
  appendChild(child) {
    child.parentNode = this;
    child._doc = this._doc;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some(c => c.contains(node));
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (matchesSimple(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => {
      for (const c of n.children) {
        if (matchesSimple(c, sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function matchesSingle(el, part) {
  part = part.trim();
  if (!part) return false;
  if (part.startsWith('#')) return el.id === part.slice(1);
  if (part.startsWith('.')) return el.classList.contains(part.slice(1));
  const mAttr = /^([a-z]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i.exec(part);
  if (mAttr) {
    const [, tag, attr, val] = mAttr;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    if (attr === 'name') return val === undefined ? !!el.name : el.name === val;
    if (attr === 'value') return val === undefined ? el.value !== '' : el.value === val;
    if (attr === 'data-kept') return !!el.dataset.kept;
    if (attr === 'for') return el.attrs.for === val;
    return el.attrs[attr] !== undefined && (val === undefined || el.attrs[attr] === val);
  }
  const mMulti = /^([a-z]+)\[([^=\]]+)="([^"]*)"\]\[([^=\]]+)="([^"]*)"\]$/i.exec(part);
  if (mMulti) {
    return el.tagName === mMulti[1].toUpperCase() && el[mMulti[2]] === mMulti[3] && el[mMulti[4]] === mMulti[5];
  }
  if (/^[a-z]+$/i.test(part)) return el.tagName === part.toUpperCase();
  return false;
}

function matchesSimple(el, sel) {
  return sel.split(',').some(s => {
    const tokens = s.trim().split(/\s+/);
    if (tokens.length === 1) return matchesSingle(el, tokens[0]);
    if (!matchesSingle(el, tokens[tokens.length - 1])) return false;
    let cur = el.parentNode;
    let idx = tokens.length - 2;
    while (cur && idx >= 0) {
      if (matchesSingle(cur, tokens[idx])) idx--;
      cur = cur.parentNode;
    }
    return idx < 0;
  });
}

function modalHarness(cals = { default: { id: 'default', name: 'Personal', color: '#4a6a8a', kind: 'local', readonly: false } }) {
  const byId = new Map();
  const doc = { activeElement: null, contains: () => true };
  const mk = (tag, opts = {}, parent = null) => {
    const el = new FakeEl(tag, opts);
    el._doc = doc;
    if (el.id) byId.set(el.id, el);
    if (parent) parent.appendChild(el);
    return el;
  };
  doc.createElement = tag => { const el = new FakeEl(tag); el._doc = doc; return el; };
  doc.getElementById = id => byId.get(id) || null;

  const rootEl = mk('div');
  doc.querySelectorAll = sel => rootEl.querySelectorAll(sel);
  doc.querySelector = sel => rootEl.querySelector(sel);

  // Build the modal DOM structure matching calendar.html
  const back = mk('div', { id: 'modal-back' }, rootEl);
  const modal = mk('div', { id: 'modal' }, back);
  mk('span', { id: 'modal-title', textContent: 'New Event' }, modal);
  mk('button', { id: 'modal-close', type: 'button' }, modal);
  const editScope = mk('div', { id: 'edit-scope' }, modal);
  mk('input', { type: 'radio', name: 'scope', value: 'all', checked: true }, editScope);
  mk('input', { type: 'radio', name: 'scope', value: 'following' }, editScope);
  mk('input', { type: 'radio', name: 'scope', value: 'only' }, editScope);
  mk('input', { id: 'f-name', type: 'text' }, modal);
  const seg = mk('div', { id: 'cat-seg' }, modal);
  mk('button', { type: 'button', classes: ['seg-btn', 'on'], dataset: { tab: 'event', cat: 'timed' } }, seg);
  mk('button', { type: 'button', classes: ['seg-btn'], dataset: { tab: 'todo', cat: 'todo' } }, seg);
  mk('button', { type: 'button', classes: ['seg-btn'], dataset: { tab: 'date', cat: 'date' } }, seg);

  const df = mk('div', { classes: ['df'] }, modal);
  mk('input', { id: 'f-due', type: 'date' }, df);
  const fPri = mk('select', { id: 'f-pri', value: '0' }, df);
  ['0', '1', '5', '9'].forEach(v => mk('option', { value: v }, fPri));
  mk('input', { id: 'f-done', type: 'checkbox' }, df);

  const bf = mk('div', { classes: ['bf'] }, modal);
  mk('select', { id: 'f-bmonth' }, bf);
  mk('input', { id: 'f-bday', type: 'number', min: 1, max: 31, value: 1 }, bf);

  const rc = mk('div', { classes: ['rc'] }, modal);
  mk('span', { id: 'lbl-start' }, rc);
  mk('input', { id: 'f-date', type: 'date' }, rc);
  const tfTime = mk('span', { classes: ['tf'] }, rc);
  mk('span', { id: 'lbl-time' }, tfTime);
  mk('input', { id: 'f-time', type: 'time', value: '09:00' }, tfTime);
  mk('input', { id: 'f-end-time', type: 'time', value: '10:00' }, tfTime);
  mk('button', { id: 'f-dur-btn', type: 'button', textContent: '1h' }, tfTime);
  const afWrap = mk('span', { classes: ['af'] }, rc);
  mk('input', { id: 'f-end-date', type: 'date' }, afWrap);
  mk('span', { id: 'f-days-badge' }, afWrap);
  mk('input', { id: 'f-days-n', type: 'number', min: 1, value: 1 }, afWrap);
  const durRow = mk('div', { id: 'f-dur-row', classes: ['hidden'] }, rc);
  mk('input', { id: 'f-dur', type: 'number', min: 0, value: 60 }, durRow);
  mk('input', { id: 'f-allday', type: 'checkbox' }, rc);
  const fKind = mk('select', { id: 'f-kind', value: 'once' }, rc);
  ['once', 'daily', 'weekly', 'monthly', 'monthly-nth', 'yearly', 'every'].forEach(v => mk('option', { value: v }, fKind));
  mk('button', { id: 'f-zone-btn', type: 'button', classes: ['tf'], textContent: 'Time zone' }, rc);
  const zoneWrap = mk('div', { id: 'f-zone-wrap', classes: ['hidden'] }, rc);
  const fZone = mk('select', { id: 'f-zone', value: '' }, zoneWrap);
  mk('option', { value: '' }, fZone);
  mk('option', { value: 'none' }, fZone);
  mk('option', { value: 'America/New_York' }, fZone);

  const rp = mk('div', { classes: ['rp'] }, rc);
  mk('div', { id: 'f-days', classes: ['wf'] }, rp);
  mk('input', { id: 'f-day', type: 'number', min: 1, max: 31, value: 1, classes: ['mf'] }, rp);
  mk('select', { id: 'f-ord', classes: ['nf'], value: 'first' }, rp);
  mk('select', { id: 'f-dow', classes: ['nf'], value: 'mon' }, rp);
  mk('select', { id: 'f-month', classes: ['yf'], value: '1' }, rp);
  mk('input', { id: 'f-yday', type: 'number', min: 1, max: 31, value: 1, classes: ['yf'] }, rp);
  mk('input', { id: 'f-period', type: 'number', min: 1, value: 60, classes: ['ef'] }, rp);
  mk('input', { id: 'f-count', type: 'number', min: 0, value: 0 }, rp);
  mk('input', { id: 'f-until', type: 'date' }, rp);
  mk('div', { id: 'kind-hint' }, rp);

  const callRow = mk('div', { classes: ['tf'] }, modal);
  const callUi = mk('div', { id: 'f-call-ui' }, callRow);
  const callNone = mk('div', { id: 'f-call-none' }, callUi);
  mk('button', { id: 'f-call-talon', type: 'button' }, callNone);
  mk('button', { id: 'f-call-meet', type: 'button' }, callNone);
  mk('button', { id: 'f-call-restore', type: 'button', classes: ['hidden'] }, callNone);
  mk('div', { id: 'f-call-hint' }, callNone);
  const callCard = mk('div', { id: 'f-call-card', classes: ['hidden'] }, callUi);
  mk('div', { id: 'f-call-provider' }, callCard);
  mk('a', { id: 'f-call-link', classes: ['hidden'] }, callCard);
  mk('div', { id: 'f-call-sub' }, callCard);
  mk('button', { id: 'f-call-copy', type: 'button', classes: ['hidden'] }, callCard);
  mk('button', { id: 'f-call-remove', type: 'button' }, callCard);
  const fCall = mk('select', { id: 'f-call', value: '' }, callRow);
  ['', 'talon', 'meet', 'keep'].forEach(v => mk('option', { value: v }, fCall));

  mk('input', { id: 'f-guests', type: 'text' }, modal);
  mk('div', { id: 'f-guests-pills' }, modal);
  mk('input', { id: 'f-loc', type: 'text' }, modal);
  mk('textarea', { id: 'f-note' }, modal);
  const fCal = mk('select', { id: 'f-cal', value: 'default' }, modal);
  Object.keys(cals).forEach(id => mk('option', { value: id, textContent: cals[id].name || id }, fCal));
  mk('input', { id: 'f-color', type: 'color', value: '#4a6a8a' }, modal);
  mk('div', { id: 'f-alarms' }, modal);
  const fAlarmAdd = mk('select', { id: 'f-alarm-add', value: '' }, modal);
  mk('option', { value: '' }, fAlarmAdd);
  mk('option', { value: 'morning' }, fAlarmAdd);
  mk('div', { id: 'f-alarm-custom', classes: ['hidden'] }, modal);
  mk('input', { id: 'f-alarm-min', type: 'number', min: 0, value: 45 }, modal);
  mk('div', { id: 'f-alarm-when', classes: ['hidden'] }, modal);
  mk('input', { id: 'f-alarm-at', type: 'datetime-local' }, modal);
  mk('div', { id: 'f-alarm-go', classes: ['hidden'] }, modal);
  mk('button', { id: 'f-alarm-ok', type: 'button' }, modal);
  mk('input', { id: 'f-tags', type: 'text' }, modal);
  mk('span', { id: 'f-status' }, modal);
  mk('button', { id: 'f-save', type: 'button' }, modal);
  mk('button', { id: 'add-btn', type: 'button' }, rootEl);
  mk('select', { id: 'zone-sel' }, rootEl);

  const pokes = [];
  const toasts = [];
  const copied = [];
  let confirms = 0;

  const ctx = vm.createContext({
    Intl, Date, Math, Array, Object, Number, String, JSON, RegExp, Error, Promise,
    document: doc,
    window: { addEventListener() {} },
    navigator: { clipboard: { writeText: async t => { copied.push(t); } } },
    setTimeout: (fn) => { return 1; },
    clearTimeout: () => {},
    confirm: () => { confirms++; return true; },
    toast: msg => { toasts.push(msg); },
    poke: (body, cb) => { pokes.push(plain(body)); if (cb) cb(true); },
    afterChange: () => {},
    refresh: () => {},
    sayRefusal: () => {},
    trapTab: () => {},
    backdropClose: () => {},
    guestText: gs => (gs || []).filter(g => (g.email || g.ship) && !g.self).map(g => g.email || g.ship).join(', '),
    isSeries: ev => (ev.cat === 'timed' || ev.cat === 'allday') && ev.kind !== 'once',
    parseTags: text => text.split(',').map(t => t.trim()).filter((t, i, a) => t && a.indexOf(t) === i),
    priBand: p => !p ? '' : p <= 4 ? 'high' : p === 5 ? 'med' : 'low',
    GUEST_ST: { accepted: 'going', tentative: 'maybe', declined: 'not going', 'needs-action': 'no answer' },
    lastTasks: [],
    renderTasks: () => {},
  });

  // Load pure helpers + add modal + modal handlers (openModal, openEdit, fSave, scope)
  vm.runInContext(jsSource.slice(0, jsSource.indexOf('// ---- shared chrome')), ctx);
  ctx.poke = (body, cb) => { pokes.push(plain(body)); if (cb) cb(true); };
  ctx.CALS = cals;
  ctx.CFG.zone = 'UTC';
  ctx.CFG.ship = '~zod';
  ctx.mkfmt();

  const addModalStart = jsSource.indexOf('// ---- add modal');
  const zoneSelStop = jsSource.indexOf('var dispSel = document.getElementById(\'zone-sel\');');
  vm.runInContext(jsSource.slice(addModalStart, zoneSelStop), ctx);

  // Pull keptZoneOption + pad2..wake (excluding wake/boot)
  const keptZoneStart = jsSource.indexOf('function keptZoneOption');
  const loadZonesStart = jsSource.indexOf('function loadZones');
  vm.runInContext(jsSource.slice(keptZoneStart, loadZonesStart), ctx);

  const pad2Start = jsSource.indexOf('function pad2(x)');
  const wakeStart = jsSource.indexOf('// the page stays current while it is open');
  vm.runInContext(jsSource.slice(pad2Start, wakeStart), ctx);

  return {
    ctx,
    el: id => doc.getElementById(id),
    pokes,
    toasts,
    copied,
    getConfirms: () => confirms,
  };
}

test('openModal initializes clean Google Calendar defaults without triggering dirty close prompt', () => {
  const h = modalHarness();
  h.ctx.openModal({ date: { y: 2026, m: 10, d: 20 }, time: '14:00' });
  assert.equal(h.el('modal-back').classList.contains('open'), true);
  assert.equal(h.el('modal-title').textContent, 'New Event');
  assert.equal(h.el('f-date').value, '2026-10-20');
  assert.equal(h.el('f-time').value, '14:00');
  assert.equal(h.el('f-end-time').value, '15:00');
  assert.equal(h.el('f-dur').value, '60');
  assert.equal(h.el('f-dur-btn').textContent, '1h');
  assert.equal(h.el('f-allday').checked, false);
  assert.equal(h.el('f-call').value, '');
  assert.equal(h.el('f-call-none').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-card').classList.contains('hidden'), true);
  assert.equal(h.el('f-dur-row').classList.contains('hidden'), true);
  assert.equal(h.el('f-zone-wrap').classList.contains('hidden'), true);

  // Closing immediately with ask=true must NOT prompt for unsaved changes
  h.ctx.closeModal(true);
  assert.equal(h.getConfirms(), 0);
  assert.equal(h.el('modal-back').classList.contains('open'), false);
});

test('start time, end time, and duration stay synchronized', () => {
  const h = modalHarness();
  h.ctx.openModal({ date: { y: 2026, m: 10, d: 20 }, time: '09:00' });

  // Changing end time updates f-dur and badge
  h.el('f-end-time').value = '10:30';
  h.el('f-end-time').dispatchEvent('change');
  assert.equal(h.el('f-dur').value, '90');
  assert.equal(h.el('f-dur-btn').textContent, '1h 30m');

  // Changing start time preserves 90m duration and shifts end time
  h.el('f-time').value = '13:00';
  h.el('f-time').dispatchEvent('change');
  assert.equal(h.el('f-end-time').value, '14:30');
  assert.equal(h.el('f-dur').value, '90');

  // Overnight wrap (23:00 -> 01:00 = 2h, +1d)
  h.el('f-time').value = '23:00';
  h.el('f-time').dispatchEvent('change');
  h.el('f-end-time').value = '01:00';
  h.el('f-end-time').dispatchEvent('change');
  assert.equal(h.el('f-dur').value, '120');
  assert.equal(h.el('f-dur-btn').textContent, '2h (+1d)');

  // Clicking duration pill reveals #f-dur-row and direct edit updates end time
  h.el('f-dur-btn').click();
  assert.equal(h.el('f-dur-row').classList.contains('hidden'), false);
  h.el('f-dur').value = '45';
  h.el('f-dur').dispatchEvent('input');
  assert.equal(h.el('f-end-time').value, '23:45');
  assert.equal(h.el('f-dur-btn').textContent, '45m');
});

test('All day toggle switches category and syncs start/end date with span_days', () => {
  const h = modalHarness();
  h.ctx.openModal({ date: { y: 2026, m: 10, d: 20 } });

  h.el('f-allday').checked = true;
  h.el('f-allday').dispatchEvent('change');
  assert.equal(h.ctx.cat, 'allday');
  assert.equal(h.el('f-end-date').value, '2026-10-20');
  assert.equal(h.el('f-days-n').value, '1');

  // Multi-day all-day event via end date
  h.el('f-end-date').value = '2026-10-23';
  h.el('f-end-date').dispatchEvent('change');
  assert.equal(h.el('f-days-n').value, '4');
  assert.equal(h.el('f-days-badge').textContent, '4 days');

  // Shifting start date preserves the 4-day span
  h.el('f-date').value = '2026-10-25';
  h.el('f-date').dispatchEvent('change');
  assert.equal(h.el('f-end-date').value, '2026-10-28');

  // End date before start clamps back to 1 day
  h.el('f-end-date').value = '2026-10-20';
  h.el('f-end-date').dispatchEvent('change');
  assert.equal(h.el('f-days-n').value, '1');
  assert.equal(h.el('f-end-date').value, '2026-10-25');

  // Switching to Task and back to Event preserves all-day state
  h.el('cat-seg').children[1].click();
  assert.equal(h.ctx.cat, 'todo');
  assert.equal(h.el('modal-title').textContent, 'New Task');
  h.el('cat-seg').children[0].click();
  assert.equal(h.ctx.cat, 'allday');
  assert.equal(h.el('f-allday').checked, true);
});

test('1-click Trunk / Groundwire call sets meta.call=talon on save and can be removed', () => {
  const h = modalHarness();
  h.ctx.openModal({ date: { y: 2026, m: 10, d: 20 }, time: '10:00' });
  h.el('f-name').value = 'Design review';

  // 1 click adds Trunk/Groundwire call
  h.el('f-call-talon').click();
  assert.equal(h.el('f-call').value, 'talon');
  assert.equal(h.el('f-call-none').classList.contains('hidden'), true);
  assert.equal(h.el('f-call-card').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-provider').textContent, 'Trunk / Groundwire call');

  // Save pokes meta.call = 'talon'
  h.el('f-save').click();
  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].action, 'add-event');
  assert.equal(h.pokes[0].meta.call, 'talon');
  assert.equal(h.pokes[0].dur_min, 60);

  // Removing resets back to 1-click buttons
  h.ctx.modalClosedAt = 0;
  h.ctx.openModal({ date: { y: 2026, m: 10, d: 20 } });
  h.el('f-call-talon').click();
  h.el('f-call-remove').click();
  assert.equal(h.el('f-call').value, '');
  assert.equal(h.el('f-call-none').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-card').classList.contains('hidden'), true);
});

test('1-click Google Meet works directly on Google calendar, auto-selects on new event, and guides when unavailable', () => {
  // Case A: Google calendar exists while default is local -> 1-click auto-selects Google calendar
  const h1 = modalHarness({
    default: { id: 'default', name: 'Personal', color: '#4a6a8a', kind: 'local', readonly: false },
    gwork: { id: 'gwork', name: 'Work (Google)', color: '#1a73e8', kind: 'google', readonly: false },
  });
  h1.ctx.openModal({ date: { y: 2026, m: 10, d: 20 } });
  h1.el('f-name').value = 'Sync';
  h1.el('f-call-meet').click();
  assert.equal(h1.el('f-cal').value, 'gwork');
  assert.equal(h1.el('f-call').value, 'meet');
  assert.equal(h1.el('f-call-provider').textContent, 'Google Meet');
  assert.match(h1.el('f-call-sub').textContent, /Work \(Google\)/);
  h1.el('f-save').click();
  assert.equal(h1.pokes[0].cal, 'gwork');
  assert.equal(h1.pokes[0].meta.call, 'meet');

  // Case B: No Google calendar linked -> shows helpful warning, does not set f-call
  const h2 = modalHarness({
    default: { id: 'default', name: 'Personal', color: '#4a6a8a', kind: 'local', readonly: false },
  });
  h2.ctx.openModal({ date: { y: 2026, m: 10, d: 20 } });
  h2.el('f-call-meet').click();
  assert.equal(h2.el('f-call').value, '');
  assert.match(h2.el('f-call-hint').textContent, /Link a Google calendar/);
  assert.equal(h2.el('f-call-hint').classList.contains('warn'), true);

  // Case C: Editing existing local event does NOT silently move it to Google calendar
  const h3 = modalHarness({
    default: { id: 'default', name: 'Personal', color: '#4a6a8a', kind: 'local', readonly: false },
    gwork: { id: 'gwork', name: 'Work (Google)', color: '#1a73e8', kind: 'google', readonly: false },
  });
  const start = Date.UTC(2026, 9, 20, 15, 0);
  h3.ctx.openEdit({
    id: 'local@ship', cal: 'default', cat: 'timed', kind: 'once', start_ms: start, fin: 'dur', dur_min: 30,
    meta: { name: 'Local meeting' }, alarms: [],
  }, { idx: 0, l: start });
  h3.el('f-call-meet').click();
  assert.equal(h3.el('f-cal').value, 'default');
  assert.equal(h3.el('f-call').value, '');
  assert.match(h3.el('f-call-hint').textContent, /Switch this event to a Google-linked calendar/);
});

test('editing an event with an existing call link displays, copies, removes, restores and strips join line', async () => {
  const h = modalHarness();
  const url = 'https://ship.example/join/#abc/0123456789abcdef0123456789abcdef';
  const start = Date.UTC(2026, 9, 20, 14, 0);
  h.ctx.openEdit({
    id: 'call@ship', cal: 'default', cat: 'timed', kind: 'once', start_ms: start, fin: 'dur', dur_min: 45,
    zone: 'America/New_York',
    meta: {
      name: 'Standup',
      conference: url,
      talon_room: 'e-abcd1234',
      note: 'Agenda\n\nJoin the call in any browser: ' + url,
      guests: [{ email: 'ana@x.test', status: 'accepted' }, { email: 'me@x.test', self: true, status: 'accepted' }],
    },
    alarms: [],
  }, { idx: 0, l: start });

  // Keeps link, detects Trunk/Groundwire provider, shows guest pill and non-default zone
  assert.equal(h.el('f-call').value, 'keep');
  assert.equal(h.el('f-call-card').classList.contains('hidden'), false);
  assert.equal(h.el('f-call-provider').textContent, 'Trunk / Groundwire call');
  assert.equal(h.el('f-call-link').href, url);
  assert.equal(h.el('f-call-copy').classList.contains('hidden'), false);
  assert.equal(h.el('f-end-time').value, '14:45');
  assert.equal(h.el('f-dur-btn').textContent, '45m');
  assert.equal(h.el('f-zone-btn').textContent, 'America/New_York');
  assert.equal(h.el('f-guests-pills').children.length, 1);

  // Copy button copies link
  h.el('f-call-copy').click();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(h.copied, [url]);

  // Remove reveals Restore; Restore brings card back
  h.el('f-call-remove').click();
  assert.equal(h.el('f-call').value, '');
  assert.equal(h.el('f-call-restore').classList.contains('hidden'), false);
  h.el('f-call-restore').click();
  assert.equal(h.el('f-call').value, 'keep');
  assert.equal(h.el('f-call-card').classList.contains('hidden'), false);

  // Removing and saving deletes conference, talon_room, and strips join line from note
  h.el('f-call-remove').click();
  h.el('f-save').click();
  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].action, 'edit-event');
  assert.equal(h.pokes[0].meta.conference, undefined);
  assert.equal(h.pokes[0].meta.talon_room, undefined);
  assert.equal(h.pokes[0].meta.note, 'Agenda');
});

test('changing edit scope on a recurring series keeps end time synchronized', () => {
  const h = modalHarness();
  const seriesStart = Date.UTC(2026, 9, 1, 9, 0);
  const occStart = Date.UTC(2026, 9, 8, 11, 30);
  h.ctx.openEdit({
    id: 'rec@ship', cal: 'default', cat: 'timed', kind: 'every',
    start_ms: seriesStart, fin: 'dur', dur_min: 60, args: { period: 1440 },
    meta: { name: 'Check-in' }, alarms: [],
  }, { idx: 7, l: occStart });

  assert.equal(h.el('f-time').value, '09:00');
  assert.equal(h.el('f-end-time').value, '10:00');

  const onlyRadio = h.el('edit-scope').querySelector('input[value="only"]');
  onlyRadio.checked = true;
  onlyRadio.dispatchEvent('change');
  assert.equal(h.el('f-date').value, '2026-10-08');
  assert.equal(h.el('f-time').value, '11:30');
  assert.equal(h.el('f-end-time').value, '12:30');
});
