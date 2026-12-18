// No browser needed: test drag-and-drop rescheduling pure helpers and
// time-grid pointer interactions directly from calendar.js as shipped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../code/nex/calendar/calendar.js'),
  'utf8'
);
const cssSource = fs.readFileSync(
  path.join(__dirname, '../../code/nex/calendar/calendar.css'),
  'utf8'
);

const plain = x => JSON.parse(JSON.stringify(x));
const settled = () => new Promise(resolve => setImmediate(resolve));

function pureContext(zone = '') {
  const ctx = vm.createContext({ Intl, Date, Math });
  vm.runInContext(source.slice(0, source.indexOf('// ---- shared chrome')), ctx);
  ctx.CFG.zone = zone;
  ctx.mkfmt();
  return ctx;
}

// ---- pure helper tests ---------------------------------------------

test('canDragEvent allows only timed events on writable calendars', () => {
  const c = pureContext();
  c.CALS = {
    default: { id: 'default', readonly: false },
    ro: { id: 'ro', readonly: true },
  };
  assert.equal(c.canDragEvent({ cat: 'timed', all: false, cal: 'default' }), true);
  assert.equal(c.canDragEvent({ cat: 'timed', all: false, cal: 'ro' }), false);
  assert.equal(c.canDragEvent({ cat: 'allday', all: true, cal: 'default' }), false);
  assert.equal(c.canDragEvent({ cat: 'date', all: true, cal: 'default' }), false);
  assert.equal(c.canDragEvent({ cat: 'todo', all: true, cal: 'default' }), false);
  assert.equal(c.canDragEvent(null), false);
});

test('colIndexFromX maps pointer X across day, multi-day, and week columns', () => {
  const c = pureContext();
  // Single day column
  assert.equal(c.colIndexFromX([{ left: 50, right: 550 }], 0), 0);
  assert.equal(c.colIndexFromX([{ left: 50, right: 550 }], 300), 0);
  assert.equal(c.colIndexFromX([{ left: 50, right: 550 }], 900), 0);

  // 3-day multi-day columns with 2px gaps
  const cols3 = [
    { left: 50, right: 150 },
    { left: 152, right: 252 },
    { left: 254, right: 354 },
  ];
  assert.equal(c.colIndexFromX(cols3, 10), 0);
  assert.equal(c.colIndexFromX(cols3, 100), 0);
  assert.equal(c.colIndexFromX(cols3, 150), 0);
  assert.equal(c.colIndexFromX(cols3, 152), 1);
  assert.equal(c.colIndexFromX(cols3, 253), 2);
  assert.equal(c.colIndexFromX(cols3, 999), 2);

  // 7-day week columns
  const cols7 = Array.from({ length: 7 }, (_, i) => ({
    left: 48 + i * 100,
    right: 48 + (i + 1) * 100,
  }));
  assert.equal(c.colIndexFromX(cols7, 48), 0);
  assert.equal(c.colIndexFromX(cols7, 349), 3);
  assert.equal(c.colIndexFromX(cols7, 740), 6);
});

test('dragTarget snaps to 15-min slots, respects grab offset, and clamps bounds', () => {
  const c = pureContext();
  const mon = c.serial(2026, 12, 14);
  const sers = [mon, mon + 1, mon + 2, mon + 3, mon + 4, mon + 5, mon + 6];

  // Grab 20px into block, drop at y=628 => raw=608 => snaps to 615 (10:15) on Wed
  assert.deepEqual(plain(c.dragTarget(sers, 2, 628, 20, 0, 15)), {
    ser: mon + 2,
    min: 615,
    colIdx: 2,
    sliceMin: 615,
  });

  // raw=607 => snaps to 600 (10:00)
  assert.deepEqual(plain(c.dragTarget(sers, 0, 627, 20, 0, 15)), {
    ser: mon,
    min: 600,
    colIdx: 0,
    sliceMin: 600,
  });

  // Clamp top at 00:00 and bottom at 23:45
  assert.equal(c.dragTarget(sers, 0, -40, 20, 0, 15).min, 0);
  assert.equal(c.dragTarget(sers, 6, 1500, 5, 0, 15).min, 1425);

  // Overnight continuation slice (event started 23:00 day before => sliceOffsetMin=60):
  // Moving the continuation slice top to 00:30 on Wed shifts event start to Tue 23:30
  assert.deepEqual(plain(c.dragTarget(sers, 2, 40, 10, 60, 15)), {
    ser: mon + 1,
    min: 1410,
    colIdx: 2,
    sliceMin: 30,
  });
  // Moving the continuation slice top to 02:00 on Wed shifts event start to Wed 01:00
  assert.deepEqual(plain(c.dragTarget(sers, 2, 130, 10, 60, 15)), {
    ser: mon + 2,
    min: 60,
    colIdx: 2,
    sliceMin: 120,
  });
});

test('wallMsInZone handles same zone, UTC, and cross-timezone events across DST', () => {
  const c = pureContext('America/New_York');
  const winterSer = c.serial(2026, 12, 15); // EST (UTC-5)
  const summerSer = c.serial(2026, 7, 15);  // EDT (UTC-4)

  // Same zone: direct wall clock
  assert.equal(
    c.wallMsInZone(winterSer, 10 * 60 + 30, 'America/New_York', 'America/New_York'),
    Date.UTC(2026, 11, 15, 10, 30)
  );

  // Event in UTC ('none') displayed in America/New_York (winter EST = UTC-5):
  // 10:00 NY == 15:00 UTC
  assert.equal(
    c.wallMsInZone(winterSer, 10 * 60, 'none', 'America/New_York'),
    Date.UTC(2026, 11, 15, 15, 0)
  );

  // Event in Europe/London (GMT = UTC+0 in Dec, BST = UTC+1 in Jul) displayed in NY:
  // 10:00 EST (Dec) == 15:00 GMT
  assert.equal(
    c.wallMsInZone(winterSer, 10 * 60, 'Europe/London', 'America/New_York'),
    Date.UTC(2026, 11, 15, 15, 0)
  );
  // 10:00 EDT (Jul, UTC-4) == 14:00 UTC == 15:00 BST
  assert.equal(
    c.wallMsInZone(summerSer, 10 * 60, 'Europe/London', 'America/New_York'),
    Date.UTC(2026, 6, 15, 15, 0)
  );
});

test('shiftRruleForMove and canShiftSeries handle safe vs complex recurring rules', () => {
  const c = pureContext();

  // Same-day shift is valid for every rule
  assert.deepEqual(
    plain(c.shiftRruleForMove('FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T000000Z', 0, 2)),
    { ok: true, rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T000000Z' }
  );
  assert.equal(
    c.canShiftSeries({ cat: 'timed', kind: 'rrule', args: { rrule: 'FREQ=MONTHLY;BYMONTHDAY=15' } }, 0),
    true
  );

  // Cross-day shift: daily and single-weekday weekly rewrite cleanly
  assert.deepEqual(
    plain(c.shiftRruleForMove('FREQ=DAILY', 2, 3)),
    { ok: true, rrule: 'FREQ=DAILY' }
  );
  assert.deepEqual(
    plain(c.shiftRruleForMove('FREQ=WEEKLY;BYDAY=MO;COUNT=8', 2, 2)),
    { ok: true, rrule: 'FREQ=WEEKLY;BYDAY=WE;COUNT=8' }
  );
  assert.deepEqual(
    plain(c.shiftRruleForMove('FREQ=WEEKLY', 1, 1)),
    { ok: true, rrule: 'FREQ=WEEKLY' }
  );

  // Cross-day shift rejected for multi-day weekly, intervals, UNTIL, monthly
  assert.equal(c.shiftRruleForMove('FREQ=WEEKLY;BYDAY=MO,WE,FR', 1, 1).ok, false);
  assert.equal(c.shiftRruleForMove('FREQ=WEEKLY;BYDAY=MO;INTERVAL=2', 1, 1).ok, false);
  assert.equal(c.shiftRruleForMove('FREQ=WEEKLY;BYDAY=MO;UNTIL=20261231T000000Z', 1, 1).ok, false);
  assert.equal(c.shiftRruleForMove('FREQ=MONTHLY;BYMONTHDAY=15', 1, 1).ok, false);
});

test('buildMovePoke handles single events (dur, to, instant, cross-zone) with undo and metadata preserved', () => {
  const c = pureContext('America/New_York');
  const tue = c.serial(2026, 12, 15);
  const wed = c.serial(2026, 12, 16);

  // Duration-based single event
  const evDur = {
    id: 'ev1@zod',
    cal: 'work',
    cat: 'timed',
    kind: 'once',
    start_ms: Date.UTC(2026, 11, 15, 9, 0),
    zone: 'America/New_York',
    fin: 'dur',
    dur_min: 45,
    meta: {
      name: 'Design sync',
      location: 'Room 4',
      note: 'Bring slides',
      tags: ['work'],
      guests: [{ email: 'a@example.com', status: 'accepted' }],
      conference: 'https://meet.example/abc',
    },
    alarms: [{ kind: 'before', s: 600, desc: '' }],
  };
  const m1 = plain(c.buildMovePoke(evDur, Date.UTC(2026, 11, 15, 14, 0), wed, 14 * 60 + 30, 'all', 'America/New_York', 0));
  assert.equal(m1.poke.action, 'edit-event');
  assert.equal(m1.poke.id, 'ev1@zod');
  assert.equal(m1.poke.home, 'work');
  assert.equal(m1.poke.cal, 'work');
  assert.equal(m1.poke.start_ms, Date.UTC(2026, 11, 16, 14, 30));
  assert.equal(m1.poke.fin, 'dur');
  assert.equal(m1.poke.dur_min, 45);
  assert.equal(m1.poke.zone, 'America/New_York');
  assert.deepEqual(m1.poke.meta, evDur.meta);
  assert.equal('alarms' in m1.poke, false); // omitted so ship keeps existing alarms
  assert.equal(m1.undo.start_ms, evDur.start_ms);
  assert.equal(m1.undo.dur_min, 45);

  // Fixed-end ('to') single event preserves exact duration
  const evTo = {
    id: 'ev2@zod',
    cal: 'default',
    cat: 'timed',
    kind: 'once',
    start_ms: Date.UTC(2026, 11, 15, 15, 0),
    end_ms: Date.UTC(2026, 11, 15, 16, 30),
    zone: 'Europe/London',
    fin: 'to',
    meta: { name: 'London call' },
  };
  // Dragged to 11:00 NY (EST = UTC-5) => 16:00 London
  const m2 = plain(c.buildMovePoke(evTo, Date.UTC(2026, 11, 15, 15, 0), tue, 11 * 60, 'all', 'America/New_York', 0));
  assert.equal(m2.poke.zone, 'Europe/London');
  assert.equal(m2.poke.start_ms, Date.UTC(2026, 11, 15, 16, 0));
  assert.equal(m2.poke.fin, 'to');
  assert.equal(m2.poke.end_ms, Date.UTC(2026, 11, 15, 17, 30));
  assert.equal(m2.undo.start_ms, Date.UTC(2026, 11, 15, 15, 0));
  assert.equal(m2.undo.end_ms, Date.UTC(2026, 11, 15, 16, 30));

  // Instant (0-minute) event
  const evInst = {
    id: 'ev3@zod',
    cal: 'default',
    cat: 'timed',
    kind: 'once',
    start_ms: Date.UTC(2026, 11, 15, 9, 0),
    zone: 'none',
    fin: 'dur',
    dur_min: 0,
    meta: { name: 'Ping' },
  };
  const m3 = plain(c.buildMovePoke(evInst, Date.UTC(2026, 11, 15, 9, 0), tue, 12 * 60, 'all', '', 0));
  assert.equal(m3.poke.dur_min, 0);
  assert.equal(m3.poke.start_ms, Date.UTC(2026, 11, 15, 12, 0));
});

test('buildMovePoke handles recurring events across only / following / all scopes', () => {
  const c = pureContext('UTC');
  const mon14 = c.serial(2026, 12, 14);
  const wed16 = c.serial(2026, 12, 16);
  const occMs = Date.UTC(2026, 11, 14, 9, 0); // 3rd occurrence (idx=2)

  const series = {
    id: 'standup@zod',
    cal: 'default',
    cat: 'timed',
    kind: 'rrule',
    start_ms: Date.UTC(2026, 11, 1, 9, 0), // Dec 1 (actually Tue, say Mon Nov 30)
    args: { rrule: 'FREQ=WEEKLY;BYDAY=MO' },
    zone: 'none',
    fin: 'dur',
    dur_min: 30,
    count: 10,
    before: 2,
    meta: { name: 'Weekly sync' },
  };
  series.start_ms = Date.UTC(2026, 10, 30, 9, 0); // Mon Nov 30

  // 1. Only this one -> edit-at
  const only = plain(c.buildMovePoke(series, occMs, wed16, 11 * 60, 'only', 'UTC', 2));
  assert.equal(only.poke.action, 'edit-at');
  assert.equal(only.poke.at_ms, occMs);
  assert.equal(only.poke.kind, 'once');
  assert.equal(only.poke.start_ms, Date.UTC(2026, 11, 16, 11, 0));
  assert.equal(only.poke.dur_min, 30);
  assert.equal(only.undo, null);

  // 2. This and following -> split-event shifting weekday MO -> WE and reducing count
  const fol = plain(c.buildMovePoke(series, occMs, wed16, 10 * 60 + 30, 'following', 'UTC', 2));
  assert.equal(fol.poke.action, 'split-event');
  assert.equal(fol.poke.idx, 2);
  assert.equal(fol.poke.start_ms, Date.UTC(2026, 11, 16, 10, 30));
  assert.equal(fol.poke.args.rrule, 'FREQ=WEEKLY;BYDAY=WE');
  assert.equal(fol.poke.count, 8);

  // 3. This and following at idx=0 degrades to edit-event ('all')
  const fol0 = plain(c.buildMovePoke(series, Date.UTC(2026, 10, 30, 9, 0), c.serial(2026, 11, 30), 10 * 60, 'following', 'UTC', 0));
  assert.equal(fol0.poke.action, 'edit-event');
  assert.equal(fol0.poke.count, 10);

  // 4. All events -> edit-event shifting base start by +2 days and BYDAY MO -> WE
  const all = plain(c.buildMovePoke(series, occMs, wed16, 10 * 60 + 15, 'all', 'UTC', 2));
  assert.equal(all.poke.action, 'edit-event');
  assert.equal(all.poke.start_ms, Date.UTC(2026, 11, 2, 10, 15));
  assert.equal(all.poke.args.rrule, 'FREQ=WEEKLY;BYDAY=WE');
  assert.equal(all.poke.count, 10);

  // 5. Same-day move on multi-day RRULE succeeds for 'all'
  const mwf = {
    ...series,
    args: { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' },
  };
  const sameDay = plain(c.buildMovePoke(mwf, occMs, mon14, 15 * 60, 'all', 'UTC', 2));
  assert.equal(sameDay.poke.action, 'edit-event');
  assert.equal(sameDay.poke.start_ms, Date.UTC(2026, 10, 30, 15, 0));
  assert.equal(sameDay.poke.args.rrule, 'FREQ=WEEKLY;BYDAY=MO,WE,FR');

  // 6. Cross-day move on multi-day RRULE returns null for 'all'
  assert.equal(c.buildMovePoke(mwf, occMs, wed16, 15 * 60, 'all', 'UTC', 2), null);
});

// ---- component / DOM drag-and-drop harness -------------------------

function makeClassList(el) {
  const set = new Set();
  return {
    add(...cs) { cs.forEach(c => { if (c) set.add(c); }); el._className = [...set].join(' '); },
    remove(...cs) { cs.forEach(c => set.delete(c)); el._className = [...set].join(' '); },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      el._className = [...set].join(' ');
      return on;
    },
    _sync(str) {
      set.clear();
      String(str || '').split(/\s+/).filter(Boolean).forEach(c => set.add(c));
    },
  };
}

function makeEl(tag, id = '') {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    _className: '',
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    textContent: '',
    title: '',
    tabIndex: -1,
    offsetWidth: 700,
    clientWidth: 700,
    scrollTop: 0,
    rect: { left: 0, top: 0, right: 100, bottom: 1440, width: 100, height: 1440 },
    attrs: {},
    focused: false,
    onclick: null,
    get className() { return el._className; },
    set className(v) { el._className = String(v || ''); el.classList._sync(v); },
    get innerHTML() { return ''; },
    set innerHTML(_v) { el.children.forEach(ch => { ch.parentNode = null; }); el.children = []; },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    remove() { if (el.parentNode) el.parentNode.removeChild(el); },
    setAttribute(k, v) { el.attrs[k] = String(v); },
    getBoundingClientRect() { return el.rect; },
    focus() { el.focused = true; },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const i = arr.findIndex(entry => entry.fn === fn);
      if (i >= 0) arr.splice(i, 1);
    },
    getListeners(type) {
      return (listeners.get(type) || []).slice();
    },
    dispatch(type, evt = {}) {
      const arr = (listeners.get(type) || []).slice();
      arr.forEach(entry => entry.fn(evt));
      if (type === 'click' && typeof el.onclick === 'function') el.onclick(evt);
    },
    querySelector(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      for (const ch of el.children) {
        if (cls && ch.classList && ch.classList.contains(cls)) return ch;
        const found = ch.querySelector ? ch.querySelector(sel) : null;
        if (found) return found;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      for (const ch of el.children) {
        if (cls && ch.classList && ch.classList.contains(cls)) out.push(ch);
        if (ch.querySelectorAll) out.push(...ch.querySelectorAll(sel));
      }
      return out;
    },
  };
  el.classList = makeClassList(el);
  return el;
}

function gridHarness({ zone = '', eventResponses = {}, pokeOk = true, selection = 'default' } = {}) {
  const byId = new Map();
  const getEl = id => {
    if (!byId.has(id)) byId.set(id, makeEl('div', id));
    return byId.get(id);
  };
  ['tg-head', 'tg-allday', 'tg-body', 'tg-scroll', 'move-back', 'move-modal',
   'move-title', 'move-when', 'move-only', 'move-following', 'move-all', 'move-cancel']
    .forEach(getEl);

  const bodyEl = makeEl('body');
  const winListeners = new Map();
  const docListeners = new Map();
  const pokes = [];
  const toasts = [];
  const pops = [];
  const modals = [];
  const fetched = [];
  let afterChangeCount = 0;
  let nextTimerId = 1;
  const timers = new Map();
  let selectionCleared = 0;
  const defaultSelection = {
    removeAllRanges() { selectionCleared++; },
  };

  const win = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, evt = {}) {
      (winListeners.get(type) || []).slice().forEach(fn => fn(evt));
    },
    getSelection() {
      return selection === 'default' ? defaultSelection : selection;
    },
  };

  const doc = {
    body: bodyEl,
    getElementById: id => byId.get(id) || null,
    createElement: tag => makeEl(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text), parentNode: null }),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, evt = {}) {
      (docListeners.get(type) || []).slice().forEach(fn => fn(evt));
    },
    listenerCount(type) {
      return (docListeners.get(type) || []).length;
    },
  };

  const ctx = vm.createContext({
    Intl, Date, Math, Promise,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: id => { timers.delete(id); },
    setInterval: () => 1, clearInterval: () => {},
    window: win,
    document: doc,
    pad2: x => ('0' + x).slice(-2),
    pressable: el => el,
    trapTab: () => {},
    backdropClose: () => {},
    hidePop: () => {},
    showPop: (ev, x, y) => { pops.push({ ev, x, y }); },
    openModal: opts => { modals.push(opts); },
    chipEl: ev => makeEl('div'),
    capChip: cp => makeEl('div'),
    load: () => {},
    afterChange: () => { afterChangeCount++; },
    sayRefusal: () => {},
    loadSeq: 1,
    toast: (text, undo) => { toasts.push({ text, undo }); },
    getJSON: pathStr => {
      fetched.push(pathStr);
      const m = /id=([^&]+)/.exec(pathStr);
      const id = m ? decodeURIComponent(m[1]) : '';
      if (eventResponses[id] instanceof Error) return Promise.reject(eventResponses[id]);
      return Promise.resolve(eventResponses[id]);
    },
    poke: (body, cb) => {
      pokes.push(plain(body));
      if (cb) cb(typeof pokeOk === 'function' ? pokeOk(body) : pokeOk);
    },
  });

  // Load pure top section + fromWall + week/day view section
  vm.runInContext(source.slice(0, source.indexOf('// ---- shared chrome')), ctx);
  vm.runInContext('function fromWall(y, m, d, hh, mm) { return fromWallIn(y, m, d, hh, mm, zfmt); }', ctx);
  // Override network functions defined in the top section with test stubs
  ctx.getJSON = pathStr => {
    fetched.push(pathStr);
    const m = /id=([^&]+)/.exec(pathStr);
    const id = m ? decodeURIComponent(m[1]) : '';
    if (eventResponses[id] instanceof Error) return Promise.reject(eventResponses[id]);
    return Promise.resolve(eventResponses[id]);
  };
  ctx.poke = (body, cb) => {
    pokes.push(plain(body));
    if (cb) cb(typeof pokeOk === 'function' ? pokeOk(body) : pokeOk);
  };
  vm.runInContext(
    source.slice(source.indexOf('// ---- week / multi-day / day view'), source.indexOf('// ---- view routing')),
    ctx
  );

  ctx.CFG.zone = zone;
  ctx.mkfmt();
  ctx.CALS = {
    default: { id: 'default', name: 'Personal', color: '#4a6a8a', readonly: false },
    ro: { id: 'ro', name: 'Read Only', color: '#888888', readonly: true },
  };
  ctx.state = { view: 'week', y: 2026, m: 12, d: 14 }; // Mon Dec 14, 2026

  function layoutCols(colWidth = 100) {
    const cols = getEl('tg-body').children.filter(ch => ch.classList && ch.classList.contains('tg-col'));
    cols.forEach((col, i) => {
      col.rect = {
        left: 48 + i * colWidth,
        top: 0,
        right: 48 + (i + 1) * colWidth,
        bottom: 1440,
        width: colWidth,
        height: 1440,
      };
      col.children.forEach(ch => {
        if (ch.classList && ch.classList.contains('blk')) {
          const top = parseFloat(ch.style.top) || 0;
          const h = parseFloat(ch.style.height) || 20;
          ch.rect = { left: col.rect.left, top, right: col.rect.right, bottom: top + h, width: colWidth, height: h };
        }
      });
    });
    return cols;
  }

  return {
    ctx, win, doc, getEl, layoutCols, pokes, toasts, pops, modals, fetched,
    getAfterChangeCount: () => afterChangeCount,
    getSelectionCleared: () => selectionCleared,
    runTimers(maxMs = Infinity) {
      for (const [id, entry] of [...timers.entries()]) {
        if ((entry.ms || 0) <= maxMs) {
          timers.delete(id);
          entry.fn();
        }
      }
    },
  };
}

test('week view: drag single event to another day and time, with live ghost, optimistic update, and undo', async () => {
  const evDetail = {
    id: 'e1@zod',
    cal: 'default',
    cat: 'timed',
    kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 9, 0),
    zone: 'none',
    fin: 'dur',
    dur_min: 60,
    meta: { name: 'Team sync', location: 'HQ' },
  };
  const h = gridHarness({ eventResponses: { 'e1@zod': evDetail } });
  const row = {
    id: 'e1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Team sync', color: '#2563eb', note: '',
    l: Date.UTC(2026, 11, 14, 9, 0), // Mon 09:00
    r: Date.UTC(2026, 11, 14, 10, 0),
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  assert.ok(blk.classList.contains('draggable'));

  // Grab Mon block at 09:15 (clientY = 555, top = 540 => grabY = 15)
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 555, pointerType: 'mouse' });
  // Move to Wed (col 2, clientX = 280) at clientY = 885 => top = 870 (14:30)
  h.win.dispatch('pointermove', { clientX: 280, clientY: 885 });

  // Active drag state: body class, source dimmed, ghost in col 2, drop-target highlighted
  assert.ok(h.doc.body.classList.contains('is-dragging'));
  assert.ok(blk.classList.contains('dragging-src'));
  assert.ok(cols[2].classList.contains('drop-target'));
  const ghost = cols[2].querySelector('.blk-ghost');
  assert.ok(ghost);
  assert.equal(ghost.style.top, '870px');
  assert.equal(ghost.querySelector('.blk-time').textContent, '14:30 – 15:30');
  assert.equal(h.fetched.length, 1);

  // Drop
  h.win.dispatch('pointerup', { clientX: 280, clientY: 885 });
  assert.equal(h.doc.body.classList.contains('is-dragging'), false);
  assert.equal(cols[2].classList.contains('drop-target'), false);

  // Optimistic update already placed block in Wed at 14:30
  assert.equal(row.l, Date.UTC(2026, 11, 16, 14, 30));
  assert.equal(row.r, Date.UTC(2026, 11, 16, 15, 30));

  // Suppress accidental col.onclick immediately after drop
  cols[2].dispatch('click', { target: cols[2], clientY: 885 });
  assert.equal(h.modals.length, 0);

  await settled();
  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].action, 'edit-event');
  assert.equal(h.pokes[0].start_ms, Date.UTC(2026, 11, 16, 14, 30));
  assert.equal(h.pokes[0].dur_min, 60);
  assert.equal(h.pokes[0].meta.location, 'HQ');
  assert.equal(h.toasts.length, 1);
  assert.equal(typeof h.toasts[0].undo, 'function');

  // Trigger Undo
  h.toasts[0].undo();
  assert.equal(row.l, Date.UTC(2026, 11, 14, 9, 0));
  assert.equal(h.pokes.length, 2);
  assert.equal(h.pokes[1].start_ms, Date.UTC(2026, 11, 14, 9, 0));
});

test('day view (1 column) and multi-day view (3 columns) drag-and-drop reschedule cleanly', async () => {
  const evDetail = {
    id: 'm1@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 8, 0), zone: 'none', fin: 'dur', dur_min: 30,
    meta: { name: 'Standup' },
  };

  // Day view (n = 1)
  const hd = gridHarness({ eventResponses: { 'm1@zod': evDetail } });
  hd.ctx.state.view = 'day';
  const rowDay = {
    id: 'm1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Standup', color: '#4a6a8a', note: '',
    l: Date.UTC(2026, 11, 14, 8, 0), r: Date.UTC(2026, 11, 14, 8, 30),
  };
  hd.ctx.renderTimeGrid([rowDay], 1);
  const dayCols = hd.layoutCols(500);
  assert.equal(dayCols.length, 1);
  const dayBlk = dayCols[0].querySelector('.blk');
  dayBlk.dispatch('pointerdown', { button: 0, clientX: 200, clientY: 490 }); // grabY = 10
  hd.win.dispatch('pointermove', { clientX: 900, clientY: 685 }); // clamped to col 0, raw=675 (11:15)
  hd.win.dispatch('pointerup', { clientX: 900, clientY: 685 });
  await settled();
  assert.equal(hd.pokes.length, 1);
  assert.equal(hd.pokes[0].start_ms, Date.UTC(2026, 11, 14, 11, 15));

  // Multi-day view (n = 3)
  const hm = gridHarness({ eventResponses: { 'm1@zod': evDetail } });
  hm.ctx.state.view = '3day';
  const rowMulti = {
    id: 'm1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Standup', color: '#4a6a8a', note: '',
    l: Date.UTC(2026, 11, 14, 8, 0), r: Date.UTC(2026, 11, 14, 8, 30),
  };
  hm.ctx.renderTimeGrid([rowMulti], 3);
  const multiCols = hm.layoutCols(200);
  assert.equal(multiCols.length, 3);
  const multiBlk = multiCols[0].querySelector('.blk');
  multiBlk.dispatch('pointerdown', { button: 0, clientX: 100, clientY: 485 }); // grabY = 5
  hm.win.dispatch('pointermove', { clientX: 520, clientY: 1010 }); // col 2 (Dec 16), raw=1005 (16:45)
  hm.win.dispatch('pointerup', { clientX: 520, clientY: 1010 });
  await settled();
  assert.equal(hm.pokes.length, 1);
  assert.equal(hm.pokes[0].start_ms, Date.UTC(2026, 11, 16, 16, 45));
});

test('click under threshold, no-op drop, mid-drag cancel, and read-only events never poke', async () => {
  const evDetail = {
    id: 'e2@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 10, 0), zone: 'none', fin: 'dur', dur_min: 60,
    meta: { name: 'Check-in' },
  };
  const h = gridHarness({ eventResponses: { 'e2@zod': evDetail } });
  const rw = {
    id: 'e2@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Check-in', color: '#4a6a8a', note: '',
    l: Date.UTC(2026, 11, 14, 10, 0), r: Date.UTC(2026, 11, 14, 11, 0),
  };
  const ro = {
    id: 'ro1@zod', cal: 'ro', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Holiday', color: '#888888', note: '',
    l: Date.UTC(2026, 11, 15, 10, 0), r: Date.UTC(2026, 11, 15, 11, 0),
  };

  h.ctx.renderTimeGrid([rw, ro], 7);
  const cols = h.layoutCols(100);
  const rwBlk = cols[0].querySelector('.blk');
  const roBlk = cols[1].querySelector('.blk');

  // Read-only block is not draggable
  assert.equal(roBlk.classList.contains('draggable'), false);
  roBlk.dispatch('pointerdown', { button: 0, clientX: 180, clientY: 610 });
  h.win.dispatch('pointermove', { clientX: 280, clientY: 700 });
  assert.equal(h.doc.body.classList.contains('is-dragging'), false);

  // Small jitter (< 5px) is treated as click, not drag
  rwBlk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 610 });
  h.win.dispatch('pointermove', { clientX: 82, clientY: 611 });
  h.win.dispatch('pointerup', { clientX: 82, clientY: 611 });
  rwBlk.dispatch('click', { stopPropagation() {}, clientX: 82, clientY: 611 });
  assert.equal(h.pops.length, 1);
  assert.equal(h.pokes.length, 0);

  // Cancel mid-drag via pointercancel
  rwBlk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 610 });
  h.win.dispatch('pointermove', { clientX: 280, clientY: 750 });
  assert.equal(h.doc.body.classList.contains('is-dragging'), true);
  h.win.dispatch('pointercancel', {});
  assert.equal(h.doc.body.classList.contains('is-dragging'), false);
  assert.equal(h.pokes.length, 0);

  // Drag away and drop back on the exact same slot (10:00 Mon) -> no poke
  rwBlk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 610 }); // grabY=10
  h.win.dispatch('pointermove', { clientX: 280, clientY: 750 });
  h.win.dispatch('pointermove', { clientX: 80, clientY: 610 });
  h.win.dispatch('pointerup', { clientX: 80, clientY: 610 });
  await settled();
  assert.equal(h.pokes.length, 0);
});

test('recurring event drag opens scope dialog, handles only/following/cancel, and hides invalid cross-day scopes', async () => {
  const series = {
    id: 'rec1@zod', cal: 'default', cat: 'timed', kind: 'rrule',
    start_ms: Date.UTC(2026, 10, 30, 9, 0),
    args: { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' },
    zone: 'none', fin: 'dur', dur_min: 30, count: 10, before: 2,
    meta: { name: 'Scrum' },
  };
  const h = gridHarness({ eventResponses: { 'rec1@zod': series } });
  const origL = Date.UTC(2026, 11, 14, 9, 0);
  const origR = Date.UTC(2026, 11, 14, 9, 30);
  const row = {
    id: 'rec1@zod', cal: 'default', idx: 2, cat: 'timed', kind: 'rrule', all: false,
    name: 'Scrum', color: '#4a6a8a', note: '', l: origL, r: origR,
  };

  // 1. Same-day drag (Mon 09:00 -> Mon 10:00): all three scopes offered; Cancel reverts
  h.ctx.renderTimeGrid([row], 7);
  let cols = h.layoutCols(100);
  let blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 545 }); // grabY=5
  h.win.dispatch('pointermove', { clientX: 80, clientY: 605 }); // 10:00
  h.win.dispatch('pointerup', { clientX: 80, clientY: 605 });
  await settled();

  assert.equal(h.getEl('move-back').classList.contains('open'), true);
  assert.equal(h.getEl('move-following').style.display, '');
  assert.equal(h.getEl('move-all').style.display, '');
  assert.equal(row.l, Date.UTC(2026, 11, 14, 10, 0));

  // Cancel reverts optimistic move and sends no poke
  h.getEl('move-cancel').onclick();
  assert.equal(h.getEl('move-back').classList.contains('open'), false);
  assert.equal(row.l, origL);
  assert.equal(h.pokes.length, 0);

  // 2. Cross-day drag on multi-weekday RRULE (Mon -> Tue 10:00): only "Only this one" shown
  cols = h.layoutCols(100);
  blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 545 });
  h.win.dispatch('pointermove', { clientX: 180, clientY: 605 }); // Tue 10:00
  h.win.dispatch('pointerup', { clientX: 180, clientY: 605 });
  await settled();

  assert.equal(h.getEl('move-back').classList.contains('open'), true);
  assert.equal(h.getEl('move-following').style.display, 'none');
  assert.equal(h.getEl('move-all').style.display, 'none');

  h.getEl('move-only').onclick();
  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].action, 'edit-at');
  assert.equal(h.pokes[0].at_ms, origL);
  assert.equal(h.pokes[0].start_ms, Date.UTC(2026, 11, 15, 10, 0));
});

test('failed poke reverts optimistic move and notifies user', async () => {
  const evDetail = {
    id: 'fail1@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 9, 0), zone: 'none', fin: 'dur', dur_min: 60,
    meta: { name: 'Call' },
  };
  const h = gridHarness({ eventResponses: { 'fail1@zod': evDetail }, pokeOk: false });
  const origL = Date.UTC(2026, 11, 14, 9, 0);
  const origR = Date.UTC(2026, 11, 14, 10, 0);
  const row = {
    id: 'fail1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Call', color: '#4a6a8a', note: '', l: origL, r: origR,
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550 }); // grabY=10
  h.win.dispatch('pointermove', { clientX: 180, clientY: 730 }); // Tue 12:00
  h.win.dispatch('pointerup', { clientX: 180, clientY: 730 });
  await settled();

  assert.equal(row.l, origL);
  assert.equal(row.r, origR);
  assert.match(h.toasts[0].text, /did not answer/);
});

test('failed event.json fetch reverts optimistic move and notifies user', async () => {
  const h = gridHarness({ eventResponses: { 'err1@zod': new Error('HTTP 500') } });
  const origL = Date.UTC(2026, 11, 14, 9, 0);
  const origR = Date.UTC(2026, 11, 14, 10, 0);
  const row = {
    id: 'err1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Sync', color: '#4a6a8a', note: '', l: origL, r: origR,
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550 });
  h.win.dispatch('pointermove', { clientX: 280, clientY: 730 });
  h.win.dispatch('pointerup', { clientX: 280, clientY: 730 });
  await settled();

  assert.equal(row.l, origL);
  assert.equal(row.r, origR);
  assert.equal(h.pokes.length, 0);
  assert.match(h.toasts[0].text, /Could not move/);
});

test('touch drag: quick swipe allows scroll, long-press prevents touchmove scroll for vertical drag', async () => {
  const evDetail = {
    id: 'touch1@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 9, 0), zone: 'none', fin: 'dur', dur_min: 60,
    meta: { name: 'Touch event' },
  };
  const h = gridHarness({ eventResponses: { 'touch1@zod': evDetail } });
  const row = {
    id: 'touch1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Touch event', color: '#2563eb', note: '',
    l: Date.UTC(2026, 11, 14, 9, 0), r: Date.UTC(2026, 11, 14, 10, 0),
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');

  // Non-passive touchmove listener is registered upfront on draggable blocks
  const tmListeners = blk.getListeners('touchmove');
  assert.equal(tmListeners.length, 1);
  assert.deepEqual(plain(tmListeners[0].opts), { passive: false });

  // 1. Touch down then immediate vertical swipe before long-press: touchmove NOT prevented
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550, pointerType: 'touch' });
  let prevented = false;
  blk.dispatch('touchmove', { cancelable: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  h.win.dispatch('pointermove', { clientX: 80, clientY: 570 }); // > 8px cancels pending touch drag
  h.runTimers(500);
  assert.equal(h.doc.body.classList.contains('is-dragging'), false);

  // 2. Touch down + 220ms long-press activates drag; vertical touchmove IS prevented
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550, pointerType: 'touch' });
  h.runTimers(220);
  assert.equal(h.doc.body.classList.contains('is-dragging'), true);

  let ctxPrevented = false;
  blk.dispatch('contextmenu', { preventDefault() { ctxPrevented = true; } });
  assert.equal(ctxPrevented, true);

  prevented = false;
  blk.dispatch('touchmove', { cancelable: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);

  // Drag vertically on the same day from 09:00 to 13:00 (top 780, grabY 10 => clientY 790)
  h.win.dispatch('pointermove', { clientX: 80, clientY: 790 });
  const ghost = cols[0].querySelector('.blk-ghost');
  assert.ok(ghost);
  assert.equal(ghost.style.top, '780px');
  h.win.dispatch('pointerup', { clientX: 80, clientY: 790 });
  await settled();

  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].start_ms, Date.UTC(2026, 11, 14, 13, 0));

  // After drop, touchmove is no longer prevented
  prevented = false;
  blk.dispatch('touchmove', { cancelable: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
});

test('mid-fetch view reload cancels recurring move with revert and toast, and tracks pendingMoves', async () => {
  const series = {
    id: 'rec2@zod', cal: 'default', cat: 'timed', kind: 'rrule',
    start_ms: Date.UTC(2026, 10, 30, 9, 0),
    args: { rrule: 'FREQ=WEEKLY;BYDAY=MO' },
    zone: 'none', fin: 'dur', dur_min: 30, count: 10, before: 2,
    meta: { name: 'Standup' },
  };
  let resolveFetch;
  const deferred = new Promise(r => { resolveFetch = r; });
  const h = gridHarness({ eventResponses: { 'rec2@zod': deferred } });
  const origL = Date.UTC(2026, 11, 14, 9, 0);
  const origR = Date.UTC(2026, 11, 14, 9, 30);
  const row = {
    id: 'rec2@zod', cal: 'default', idx: 2, cat: 'timed', kind: 'rrule', all: false,
    name: 'Standup', color: '#4a6a8a', note: '', l: origL, r: origR,
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 545 });
  h.win.dispatch('pointermove', { clientX: 180, clientY: 605 });
  h.win.dispatch('pointerup', { clientX: 180, clientY: 605 });

  // While event.json fetch is in flight, pendingMoves > 0 blocks wake() refreshes
  assert.equal(h.ctx.pendingMoves, 1);
  assert.equal(row.l, Date.UTC(2026, 11, 15, 10, 0));

  // Simulate view reload mid-fetch
  h.ctx.loadSeq++;
  resolveFetch(series);
  await settled();

  assert.equal(h.ctx.pendingMoves, 0);
  assert.equal(h.getEl('move-back').classList.contains('open'), false);
  assert.equal(row.l, origL);
  assert.equal(row.r, origR);
  assert.equal(h.pokes.length, 0);
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0].text, /reloaded.*not moved/i);
});

test('calendar.css disables text selection in month and time grid views and during drag', () => {
  const ruleFor = selector => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = cssSource.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'm'));
    assert.ok(m, `expected CSS rule for ${selector}`);
    return m[1];
  };

  for (const sel of ['#month-view', '#time-view', '.blk.draggable']) {
    const decls = ruleFor(sel);
    assert.match(decls, /(?<![-\w])user-select\s*:\s*none\b/, `${sel} should set user-select: none`);
    assert.match(decls, /-webkit-user-select\s*:\s*none\b/, `${sel} should set -webkit-user-select: none`);
  }

  const dragDecls = ruleFor('body.is-dragging, body.is-dragging *');
  assert.match(dragDecls, /(?<![-\w])user-select\s*:\s*none\s*!important\b/);
  assert.match(dragDecls, /-webkit-user-select\s*:\s*none\s*!important\b/);

  // Non-grid views and detail surfaces must stay selectable and live outside the grid containers
  for (const sel of ['#pop', '#modal', '#settings-modal', '#tasks-view']) {
    const decls = ruleFor(sel);
    assert.doesNotMatch(decls, /\buser-select\s*:\s*none\b/, `${sel} should remain selectable`);
  }

  const htmlSource = fs.readFileSync(
    path.join(__dirname, '../../code/nex/calendar/calendar.html'),
    'utf8',
  );
  // Extract the raw inner HTML of #month-view and #time-view (tracking nested divs)
  const extractElementHtml = (html, id) => {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start >= 0, `expected #${id} in calendar.html`);
    const open = html.lastIndexOf('<div', start);
    let depth = 0;
    const tagRe = /<\/?div\b[^>]*>/g;
    tagRe.lastIndex = open;
    let m;
    while ((m = tagRe.exec(html))) {
      depth += m[0].startsWith('</') ? -1 : 1;
      if (depth === 0) return html.slice(open, tagRe.lastIndex);
    }
    throw new Error(`unclosed #${id}`);
  };
  const gridHtml = extractElementHtml(htmlSource, 'month-view') + extractElementHtml(htmlSource, 'time-view');
  for (const id of ['pop', 'modal', 'settings-modal', 'tasks-view']) {
    assert.ok(htmlSource.includes(`id="${id}"`), `expected #${id} in calendar.html`);
    assert.equal(
      gridHtml.includes(`id="${id}"`),
      false,
      `#${id} must not be nested inside #month-view or #time-view (where user-select: none applies)`,
    );
  }
});

test('drag start clears active text selection, suppresses selectstart and dragstart, and cleans up', async () => {
  const evDetail = {
    id: 'sel1@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 9, 0), zone: 'none', fin: 'dur', dur_min: 60,
    meta: { name: 'Design review' },
  };
  const h = gridHarness({ eventResponses: { 'sel1@zod': evDetail } });
  const rw = {
    id: 'sel1@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Design review', color: '#2563eb', note: '',
    l: Date.UTC(2026, 11, 14, 9, 0), r: Date.UTC(2026, 11, 14, 10, 0),
  };
  const ro = {
    id: 'selro@zod', cal: 'ro', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Read-only event', color: '#888888', note: '',
    l: Date.UTC(2026, 11, 15, 9, 0), r: Date.UTC(2026, 11, 15, 10, 0),
  };

  h.ctx.renderTimeGrid([rw, ro], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  const roBlk = cols[1].querySelector('.blk');

  const dispatchSelectStart = () => {
    let prevented = false;
    h.doc.dispatch('selectstart', { preventDefault() { prevented = true; } });
    return prevented;
  };

  // Before any drag: selectstart is not prevented
  assert.equal(dispatchSelectStart(), false);
  assert.equal(h.getSelectionCleared(), 0);

  // Native HTML5 dragstart is prevented on draggable blocks (not attached on read-only)
  let dragStartPrevented = false;
  blk.dispatch('dragstart', { preventDefault() { dragStartPrevented = true; } });
  assert.equal(dragStartPrevented, true);
  assert.equal(roBlk.getListeners('dragstart').length, 0);

  // 1. Pointer down clears active text selection immediately & blocks selectstart even before threshold
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550, pointerType: 'mouse' });
  assert.equal(h.getSelectionCleared(), 1);
  assert.equal(h.doc.listenerCount('selectstart'), 1);
  assert.equal(dispatchSelectStart(), true);

  // Crossing drag threshold activates drag and clears selection again
  h.win.dispatch('pointermove', { clientX: 280, clientY: 670 });
  assert.equal(h.doc.body.classList.contains('is-dragging'), true);
  assert.equal(h.getSelectionCleared(), 2);
  assert.equal(dispatchSelectStart(), true);

  // Dropping removes selectstart listener and restores normal selection
  h.win.dispatch('pointerup', { clientX: 280, clientY: 670 });
  assert.equal(h.doc.listenerCount('selectstart'), 0);
  assert.equal(dispatchSelectStart(), false);
  await settled();

  // Re-fetch cols/blk after optimistic renderTimeGrid (rw moved to Wed, col 2)
  const cols2 = h.layoutCols(100);
  const blk2 = cols2[2].querySelector('.blk');

  // 2. Click under threshold (never activates) still cleans up selectstart listener on pointerup
  const clearedBeforeClick = h.getSelectionCleared();
  blk2.dispatch('pointerdown', { button: 0, clientX: 280, clientY: 670, pointerType: 'mouse' });
  assert.equal(h.getSelectionCleared(), clearedBeforeClick + 1);
  assert.equal(h.doc.listenerCount('selectstart'), 1);
  assert.equal(dispatchSelectStart(), true);
  h.win.dispatch('pointerup', { clientX: 281, clientY: 671 });
  assert.equal(h.doc.listenerCount('selectstart'), 0);
  assert.equal(dispatchSelectStart(), false);

  // 3. Touch swipe cancel cleans up selectstart listener
  blk2.dispatch('pointerdown', { button: 0, clientX: 280, clientY: 670, pointerType: 'touch' });
  assert.equal(h.doc.listenerCount('selectstart'), 1);
  h.win.dispatch('pointermove', { clientX: 280, clientY: 690 });
  assert.equal(h.doc.listenerCount('selectstart'), 0);
  assert.equal(dispatchSelectStart(), false);

  // 4. Blur mid-drag cleans up selectstart listener
  blk2.dispatch('pointerdown', { button: 0, clientX: 280, clientY: 670, pointerType: 'mouse' });
  h.win.dispatch('pointermove', { clientX: 380, clientY: 730 });
  assert.equal(h.doc.listenerCount('selectstart'), 1);
  h.win.dispatch('blur', {});
  assert.equal(h.doc.listenerCount('selectstart'), 0);
  assert.equal(dispatchSelectStart(), false);
});

test('clearSelection tolerates null window.getSelection() without breaking drag', async () => {
  const evDetail = {
    id: 'nullsel@zod', cal: 'default', cat: 'timed', kind: 'once',
    start_ms: Date.UTC(2026, 11, 14, 9, 0), zone: 'none', fin: 'dur', dur_min: 60,
    meta: { name: 'Null selection test' },
  };
  const h = gridHarness({ eventResponses: { 'nullsel@zod': evDetail }, selection: null });
  const row = {
    id: 'nullsel@zod', cal: 'default', idx: 0, cat: 'timed', kind: 'once', all: false,
    name: 'Null selection test', color: '#2563eb', note: '',
    l: Date.UTC(2026, 11, 14, 9, 0), r: Date.UTC(2026, 11, 14, 10, 0),
  };

  h.ctx.renderTimeGrid([row], 7);
  const cols = h.layoutCols(100);
  const blk = cols[0].querySelector('.blk');
  blk.dispatch('pointerdown', { button: 0, clientX: 80, clientY: 550, pointerType: 'mouse' });
  h.win.dispatch('pointermove', { clientX: 180, clientY: 670 });
  h.win.dispatch('pointerup', { clientX: 180, clientY: 670 });
  await settled();
  assert.equal(h.pokes.length, 1);
  assert.equal(h.pokes[0].start_ms, Date.UTC(2026, 11, 15, 11, 0));
});
