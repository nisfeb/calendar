// No browser needed: exercises the real 3-day / 4-day multi-day time-grid,
// routing, keyboard shortcuts, and boot logic shipped in calendar.js against
// an in-memory DOM.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../../code/nex/calendar');
const html = fs.readFileSync(path.join(root, 'calendar.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'calendar.css'), 'utf8');
const source = fs.readFileSync(path.join(root, 'calendar.js'), 'utf8');

class FakeClassList {
  constructor(el) { this.el = el; }
  _parts() { return (this.el.className || '').trim().split(/\s+/).filter(Boolean); }
  contains(cls) { return this._parts().includes(cls); }
  add(...cs) {
    const s = new Set(this._parts());
    cs.forEach(c => s.add(c));
    this.el.className = [...s].join(' ');
  }
  remove(...cs) {
    const s = new Set(this._parts());
    cs.forEach(c => s.delete(c));
    this.el.className = [...s].join(' ');
  }
  toggle(cls, force) {
    const on = force === undefined ? !this.contains(cls) : !!force;
    if (on) this.add(cls); else this.remove(cls);
    return on;
  }
}

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.classList = new FakeClassList(this);
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this.offsetWidth = 800;
    this.clientWidth = 788;
    this.scrollTop = 0;
    this.title = '';
    this.onclick = null;
  }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  get innerHTML() { return ''; }
  set innerHTML(v) {
    this._text = '';
    this.children = [];
  }
  appendChild(child) {
    if (typeof child === 'string') child = { textContent: child, children: [], attrs: {} };
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  getBoundingClientRect() { return { top: 100, left: 48, bottom: 1540, right: 248 }; }
  _matches(sel) {
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = node => {
      for (const c of node.children || []) {
        if (c._matches && c._matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function createHarness({ nowMs = Date.UTC(2026, 11, 14, 14, 35), zone = 'UTC', search = '', rows = [] } = {}) {
  const byId = new Map();
  const docListeners = {};
  const ensure = id => {
    if (!byId.has(id)) {
      const el = new FakeElement('div');
      el.id = id;
      byId.set(id, el);
    }
    return byId.get(id);
  };
  const pop = ensure('pop');
  pop.classList.add('hidden');
  ensure('modal-back');
  ensure('settings-back');

  const urls = [];
  const fetches = [];
  const openedModals = [];
  const intervals = [];
  let nextTimerId = 1;
  let currentNow = nowMs;

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(currentNow);
      else super(...args);
    }
    static now() { return currentNow; }
  }

  const document = {
    getElementById: id => ensure(id),
    createElement: tag => new FakeElement(tag),
    createTextNode: text => ({ textContent: String(text), children: [] }),
    addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
    querySelectorAll: () => [],
  };

  const context = vm.createContext({
    Intl, Math, URLSearchParams, Promise, console,
    Date: FakeDate,
    document,
    window: { addEventListener() {}, removeEventListener() {} },
    trapTab: () => {},
    backdropClose: () => {},
    syncDispZone: () => {},
    location: { pathname: '/apps/calendar', search },
    history: {
      replaceState: (_s, _t, u) => { urls.push(u); context.location.search = u.includes('?') ? u.slice(u.indexOf('?')) : ''; },
    },
    setTimeout: () => nextTimerId++,
    clearTimeout: () => {},
    setInterval: (fn, ms) => {
      const rec = { id: nextTimerId++, fn, ms, cleared: false };
      intervals.push(rec);
      return rec.id;
    },
    clearInterval: id => {
      const rec = intervals.find(x => x.id === id);
      if (rec) rec.cleared = true;
    },
    openModal: opts => { openedModals.push(opts); },
    hidePop: () => {},
    showPop: () => {},
    loadTags: () => {},
    loadInvites: () => {},
    loadTasks: cb => cb([]),
    renderTasks: () => {},
    renderMonth: () => {},
    monthCells: () => Array.from({ length: 42 }, (_, i) => context.unserial(context.serial(2026, 11, 30) + i)),
    pad2: x => ('0' + x).slice(-2),
    msToUTC: ms => {
      const dt = new Date(ms);
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), hh: dt.getUTCHours(), mm: dt.getUTCMinutes() };
    },
  });

  // Load pure helpers (top of file up to shared chrome)
  vm.runInContext(source.slice(0, source.indexOf('// ---- shared chrome')), context);
  context.CFG.zone = zone;
  context.mkfmt();
  context.label = ensure('month-label');
  context.pop = pop;
  context.back = ensure('modal-back');
  context.settingsBack = ensure('settings-back');
  context.monthRows = null;

  // Stub fetchWindow to record requested ranges and deliver test rows synchronously
  let activeRows = rows;
  context.fetchWindow = (fromMs, toMs, cb) => {
    fetches.push({ fromMs, toMs });
    cb(activeRows);
  };

  // Load chipEl, time-grid rendering, view routing, keyboard shortcuts, and boot
  vm.runInContext(source.slice(source.indexOf('function chipEl('), source.indexOf('// ---- month view')), context);
  vm.runInContext(source.slice(source.indexOf('// ---- week / multi-day / day view'), source.indexOf('// ---- tasks view')), context);
  vm.runInContext(source.slice(source.indexOf("document.addEventListener('keydown', function(e) {\n  if (e.ctrlKey"), source.indexOf('// ---- add modal')), context);
  vm.runInContext(source.slice(source.indexOf('function boot()'), source.indexOf("getJSON('/config.json')")), context);

  return {
    context,
    el: ensure,
    urls,
    fetches,
    openedModals,
    intervals,
    setRows: r => { activeRows = r; },
    setNow: ms => { currentNow = ms; },
    keydown: (key, tagName = 'BODY') => {
      const e = { key, ctrlKey: false, metaKey: false, altKey: false, target: { tagName }, preventDefault() {} };
      (docListeners.keydown || []).forEach(fn => fn(e));
    },
  };
}

test('calendar.html provides 4 Days and 3 Days view buttons alongside Month, Week, Day, Tasks', () => {
  const viewsBlock = html.slice(html.indexOf('<div id="views">'), html.indexOf('</div>', html.indexOf('<div id="views">')));
  const ids = [...viewsBlock.matchAll(/id="(v-[^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['v-month', 'v-week', 'v-4day', 'v-3day', 'v-day', 'v-tasks']);
  assert.match(viewsBlock, />4 Days</);
  assert.match(viewsBlock, />3 Days</);
  assert.match(css, /\.now-line\s*\{[^}]*background:\s*#ef4444/);
  assert.match(css, /\.tg-col\s*\{[^}]*flex:\s*1 1 0;\s*min-width:\s*0;/);
});

test('3-day and 4-day views render vertical hours, horizontal day columns, and proper headers', () => {
  const h = createHarness({ nowMs: Date.UTC(2026, 11, 14, 10, 15) });
  h.context.boot();

  // Switch to 4-day view via button
  h.el('v-4day').onclick();
  assert.equal(h.context.state.view, '4day');
  assert.equal(h.el('v-4day').classList.contains('on'), true);
  assert.equal(h.el('v-week').classList.contains('on'), false);
  assert.equal(h.el('time-view').style.display, 'flex');
  assert.equal(h.el('month-view').style.display, 'none');
  assert.equal(h.el('tasks-view').style.display, 'none');
  assert.equal(h.el('month-label').textContent, 'Dec 14 – 17, 2026');
  assert.equal(h.el('month-label').querySelector('.wk-sub'), null);
  assert.equal(h.urls.at(-1), '/apps/calendar?view=4day&date=2026-12-14');

  // Horizontal days: 4 headers, 4 all-day lanes, 4 time columns
  const head4 = h.el('tg-head').querySelectorAll('.tg-day');
  assert.deepEqual(head4.map(d => d.textContent), ['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17']);
  assert.equal(head4[0].classList.contains('today'), true);
  assert.equal(head4[0].getAttribute('aria-current'), 'date');
  assert.equal(h.el('tg-allday').querySelectorAll('.ad-col').length, 4);
  const cols4 = h.el('tg-body').querySelectorAll('.tg-col');
  assert.equal(cols4.length, 4);

  // Vertical hours: 23 hour labels (1..23) on axis and 23 hour lines per column
  const axis = h.el('tg-body').querySelector('#tg-axis');
  assert.ok(axis);
  const hourLabels = axis.querySelectorAll('.hour-label');
  assert.equal(hourLabels.length, 23);
  assert.equal(hourLabels[0].style.top, '60px');
  assert.equal(hourLabels[22].style.top, '1380px');
  cols4.forEach(col => assert.equal(col.querySelectorAll('.hour-line').length, 23));

  // Switch to 3-day view via button
  h.el('v-3day').onclick();
  assert.equal(h.context.state.view, '3day');
  assert.equal(h.el('v-3day').classList.contains('on'), true);
  assert.equal(h.el('v-4day').classList.contains('on'), false);
  assert.equal(h.el('month-label').textContent, 'Dec 14 – 16, 2026');
  assert.deepEqual(h.el('tg-head').querySelectorAll('.tg-day').map(d => d.textContent), ['Mon 14', 'Tue 15', 'Wed 16']);
  assert.equal(h.el('tg-allday').querySelectorAll('.ad-col').length, 3);
  assert.equal(h.el('tg-body').querySelectorAll('.tg-col').length, 3);

  // Week view still shows Week N badge
  h.el('v-week').onclick();
  assert.ok(h.el('month-label').querySelector('.wk-sub'));
  assert.match(h.el('month-label').textContent, /Week 51/);
});

test('current-time red line sits in today column at calendar-zone minute offset and tracks updates', () => {
  // 2026-12-15 19:42 UTC = 14:42 EST (America/New_York, UTC-5)
  const nowMs = Date.UTC(2026, 11, 15, 19, 42);
  const h = createHarness({ nowMs, zone: 'America/New_York', search: '?view=4day&date=2026-12-14' });
  h.context.boot();

  // Dec 15 is column index 1 in [Dec 14, Dec 15, Dec 16, Dec 17]
  const cols = h.el('tg-body').querySelectorAll('.tg-col');
  assert.equal(cols.length, 4);
  assert.equal(cols[0].querySelector('.now-line'), null);
  const line = cols[1].querySelector('.now-line');
  assert.ok(line, 'expected .now-line in today (column 1)');
  assert.equal(line.style.top, (14 * 60 + 42) + 'px');
  assert.equal(cols[2].querySelector('.now-line'), null);
  assert.equal(cols[3].querySelector('.now-line'), null);

  // Timer updates the line as time moves forward
  assert.equal(h.intervals.length, 1);
  assert.equal(h.intervals[0].ms, 60000);
  h.setNow(Date.UTC(2026, 11, 15, 20, 5)); // 15:05 EST
  h.intervals[0].fn();
  assert.equal(cols[1].querySelector('.now-line').style.top, (15 * 60 + 5) + 'px');

  // Stepping forward 4 days moves today out of view -> no .now-line
  h.el('next').onclick();
  assert.equal(h.el('month-label').textContent, 'Dec 18 – 21, 2026');
  assert.equal(h.el('tg-body').querySelector('.now-line'), null);

  // Switching to Month clears the now-line interval
  const activeTimer = h.intervals.at(-1);
  assert.equal(activeTimer.cleared, false);
  h.el('v-month').onclick();
  assert.equal(activeTimer.cleared, true);
});

test('3-day and 4-day views render timed, overlapping, overnight, and all-day events in the right columns', () => {
  const rows = [
    // Two overlapping timed events on Dec 15 (col 1)
    { id: 'a', name: 'Standup', color: '#2563eb', all: false, l: Date.UTC(2026, 11, 15, 9, 0), r: Date.UTC(2026, 11, 15, 10, 0) },
    { id: 'b', name: 'Design', color: '#10b981', all: false, l: Date.UTC(2026, 11, 15, 9, 30), r: Date.UTC(2026, 11, 15, 10, 30) },
    // Overnight event spanning Dec 15 23:00 -> Dec 16 01:00 (cols 1 and 2)
    { id: 'c', name: 'Deploy', color: '#8b5cf6', all: false, l: Date.UTC(2026, 11, 15, 23, 0), r: Date.UTC(2026, 11, 16, 1, 0) },
    // Multi-day all-day event Dec 14..15 (cols 0 and 1)
    { id: 'd', name: 'Offsite', color: '#f59e0b', all: true, l: Date.UTC(2026, 11, 14, 0, 0), r: Date.UTC(2026, 11, 16, 0, 0) },
  ];
  const h = createHarness({ nowMs: Date.UTC(2026, 11, 14, 12, 0), search: '?view=3day&date=2026-12-14', rows });
  h.context.boot();

  const cols = h.el('tg-body').querySelectorAll('.tg-col');
  const lanes = h.el('tg-allday').querySelectorAll('.ad-col');
  assert.equal(cols.length, 3);

  // All-day event in col 0 and continuation in col 1, absent in col 2
  assert.equal(lanes[0].querySelectorAll('.chip').length, 1);
  assert.equal(lanes[0].querySelector('.chip').classList.contains('cont'), false);
  assert.equal(lanes[1].querySelectorAll('.chip').length, 1);
  assert.equal(lanes[1].querySelector('.chip').classList.contains('cont'), true);
  assert.equal(lanes[2].querySelectorAll('.chip').length, 0);

  // Timed events on Dec 15 (col 1): Standup & Design packed 50/50 + Deploy 23:00-24:00
  const blks1 = cols[1].querySelectorAll('.blk');
  assert.equal(blks1.length, 3);
  assert.equal(blks1[0].style.top, (9 * 60) + 'px');
  assert.equal(blks1[0].style.width, 'calc(50% - 3px)');
  assert.equal(blks1[1].style.left, '50%');
  assert.equal(blks1[2].style.top, (23 * 60) + 'px');

  // Overnight tail on Dec 16 (col 2): 00:00-01:00
  const blks2 = cols[2].querySelectorAll('.blk');
  assert.equal(blks2.length, 1);
  assert.equal(blks2[0].style.top, '0px');
  assert.equal(blks2[0].style.height, '60px');

  // Clicking a column opens modal on that day with snapped 30-min time
  cols[2].onclick({ target: cols[2], clientY: 100 + 13 * 60 + 40 }); // rect.top = 100 -> 13:30
  assert.equal(h.openedModals.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.openedModals[0])), {
    date: { y: 2026, m: 12, d: 16 },
    time: '13:30',
    kind: 'once',
  });

  // Clicking a day header drills into day view for that date
  h.el('tg-head').querySelectorAll('.tg-day')[2].onclick();
  assert.equal(h.context.state.view, 'day');
  assert.deepEqual({ y: h.context.state.y, m: h.context.state.m, d: h.context.state.d }, { y: 2026, m: 12, d: 16 });
});

test('keyboard shortcuts 3/4, prev/next stepping, and URL boot validation work', () => {
  const h = createHarness({ nowMs: Date.UTC(2026, 11, 14, 12, 0), search: '?view=invalid&date=2026-12-14' });
  h.context.boot();
  // Invalid ?view= falls back to default month
  assert.equal(h.context.state.view, 'month');

  // Keys 3 and 4 switch views; ignored inside INPUT
  h.keydown('3', 'INPUT');
  assert.equal(h.context.state.view, 'month');
  h.keydown('3');
  assert.equal(h.context.state.view, '3day');
  assert.equal(h.el('tg-body').querySelectorAll('.tg-col').length, 3);

  // Step forward and back by 3 days
  h.keydown('ArrowRight');
  assert.equal(h.el('month-label').textContent, 'Dec 17 – 19, 2026');
  const lastFetch = h.fetches.at(-1);
  assert.equal(lastFetch.fromMs, Date.UTC(2026, 11, 16));
  assert.equal(lastFetch.toMs, Date.UTC(2026, 11, 21));

  h.keydown('ArrowLeft');
  assert.equal(h.el('month-label').textContent, 'Dec 14 – 16, 2026');

  // Switch to 4-day with key '4' and step back across month boundary
  h.keydown('4');
  assert.equal(h.context.state.view, '4day');
  assert.equal(h.el('month-label').textContent, 'Dec 14 – 17, 2026');
  h.el('prev').onclick();
  assert.equal(h.el('month-label').textContent, 'Dec 10 – 13, 2026');
});
