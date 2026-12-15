// No browser needed: exercise the header timezone indicator and selector
// wiring shipped in calendar.js and calendar.html with an in-memory DOM.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../..');
const jsSource = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.js'), 'utf8');
const htmlSource = fs.readFileSync(path.join(root, 'code/nex/calendar/calendar.html'), 'utf8');

function makeSelect(id, opts = {}) {
  const listeners = {};
  const el = {
    id,
    value: '',
    options: [],
    focused: 0,
    pickerOpened: 0,
    clicked: 0,
    set innerHTML(v) {
      if (v === '') this.options = [];
    },
    appendChild(opt) {
      this.options.push(opt);
      if (!this.value) this.value = opt.value;
      return opt;
    },
    querySelector(sel) {
      if (sel === 'option[data-kept]') {
        return this.options.find(o => o.dataset && o.dataset.kept) || null;
      }
      return null;
    },
    focus() {
      this.focused++;
      (listeners.focus || []).forEach(fn => fn());
    },
    click() {
      this.clicked++;
      (listeners.click || []).forEach(fn => fn());
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    dispatch(type) {
      (listeners[type] || []).forEach(fn => fn());
    },
  };
  if (opts.showPicker !== false) {
    el.showPicker = typeof opts.showPicker === 'function'
      ? opts.showPicker
      : () => { el.pickerOpened++; };
  }
  return el;
}

function makeButton(id) {
  const attrs = {};
  return {
    id,
    title: '',
    onclick: null,
    setAttribute(k, v) { attrs[k] = v; },
    getAttribute(k) { return attrs[k]; },
  };
}

function harness(opts = {}) {
  const zoneSel = makeSelect('f-zone');
  const dispSel = makeSelect('zone-sel', opts);
  const globeBtn = makeButton('globe-btn');
  const byId = { 'f-zone': zoneSel, 'zone-sel': dispSel, 'globe-btn': globeBtn };

  const pokes = [];
  const toasts = [];
  const alerts = [];
  let zoneFetches = 0;
  let configFetches = 0;
  let loads = 0;
  let mkfmts = 0;
  let zonesImpl = opts.zonesImpl || (async () => ['America/New_York', 'Europe/London', 'Asia/Tokyo']);
  let configImpl = opts.configImpl || (async () => ({ zone: opts.zone || '', ball: '', ship: '', title: 'Calendar' }));
  let pokeOk = opts.pokeOk !== undefined ? opts.pokeOk : true;
  const browserZone = opts.browserZone !== undefined ? opts.browserZone : 'America/New_York';

  const context = vm.createContext({
    Promise,
    URLSearchParams,
    location: { search: opts.search || '' },
    state: { view: 'month', y: 0, m: 0, d: 0 },
    Intl: {
      DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: browserZone }) }),
    },
    localStorage: {
      store: {},
      getItem(k) { return this.store[k] || null; },
      setItem(k, v) { this.store[k] = String(v); },
    },
    CFG: { zone: opts.zone || '', ball: '', title: 'Calendar' },
    document: {
      title: 'Calendar',
      getElementById: id => byId[id] || null,
      createElement: tag => {
        const node = { tagName: tag.toUpperCase(), value: '', textContent: '', dataset: {} };
        node.remove = () => {
          [zoneSel, dispSel].forEach(sel => {
            const idx = sel.options.indexOf(node);
            if (idx >= 0) sel.options.splice(idx, 1);
          });
        };
        return node;
      },
    },
    getJSON: path => {
      if (path === '/zones.json') {
        zoneFetches++;
        return Promise.resolve(zonesImpl());
      }
      if (path === '/config.json') {
        configFetches++;
        return Promise.resolve(configImpl());
      }
      return Promise.reject(new Error('unexpected ' + path));
    },
    poke: (body, cb) => {
      pokes.push(body);
      if (cb) cb(pokeOk);
    },
    mkfmt: () => { mkfmts++; },
    load: () => { loads++; },
    loadTags: () => {},
    loadInvites: () => {},
    loadCals: () => {},
    loadGoogleStatus: () => {},
    VIEWS: ['month', 'week', '4day', '3day', 'day', 'tasks'],
    goToday: () => {},
    toast: (text, undo, label) => { toasts.push({ text, undo, label }); },
    alert: msg => { alerts.push(msg); },
  });

  const zonesBlock = jsSource.slice(
    jsSource.indexOf("var zoneSel = document.getElementById('f-zone');"),
    jsSource.indexOf('// target: pick the axis date')
  );
  const headerBlock = jsSource.slice(
    jsSource.indexOf('// ---- header timezone selector'),
    jsSource.indexOf('// ---- end header timezone selector')
  );
  const bootBlock = jsSource.slice(
    jsSource.indexOf('// ---- boot'),
    jsSource.indexOf('// browser notifications:')
  );
  vm.runInContext(zonesBlock, context);
  vm.runInContext(headerBlock, context);
  if (opts.boot) {
    vm.runInContext(bootBlock, context);
  } else {
    context.configLoaded = opts.configLoaded !== undefined ? opts.configLoaded : true;
  }

  return {
    context, zoneSel, dispSel, globeBtn, pokes, toasts, alerts,
    get zoneFetches() { return zoneFetches; },
    get configFetches() { return configFetches; },
    get loads() { return loads; },
    get mkfmts() { return mkfmts; },
    setZonesImpl(fn) { zonesImpl = fn; },
    setPokeOk(v) { pokeOk = v; },
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('calendar.html wires header globe indicator to #zone-sel with accessible attributes', () => {
  assert.match(htmlSource, /<select id="zone-sel"[^>]*aria-label="Calendar timezone"/);
  assert.match(htmlSource, /<button id="globe-btn"[^>]*type="button"[^>]*aria-controls="zone-sel"/);
});

test('clicking header timezone indicator opens #zone-sel dropdown even when already on browser timezone', async () => {
  const h = harness({ zone: 'America/New_York', browserZone: 'America/New_York' });
  await h.context.loadZones();
  assert.equal(h.dispSel.value, 'America/New_York');

  h.globeBtn.onclick();
  assert.equal(h.dispSel.focused, 1);
  assert.equal(h.dispSel.pickerOpened, 1);
  assert.equal(h.pokes.length, 0);
});

test('clicking header timezone indicator opens #zone-sel dropdown when calendar timezone differs from browser timezone', async () => {
  const h = harness({ zone: '', browserZone: 'America/New_York' });
  await h.context.loadZones();
  assert.equal(h.dispSel.value, 'none');

  h.globeBtn.onclick();
  assert.equal(h.dispSel.focused, 1);
  assert.equal(h.dispSel.pickerOpened, 1);
  assert.equal(h.pokes.length, 0);
});

test('falls back to focus and click when select.showPicker is absent or throws', async () => {
  const h1 = harness({ showPicker: false });
  await h1.context.loadZones();
  h1.globeBtn.onclick();
  assert.equal(h1.dispSel.focused, 1);
  assert.equal(h1.dispSel.clicked, 1);

  let threw = 0;
  const h2 = harness({ showPicker: () => { threw++; throw new Error('NotAllowedError'); } });
  await h2.context.loadZones();
  h2.globeBtn.onclick();
  assert.equal(threw, 1);
  assert.equal(h2.dispSel.focused, 1);
  assert.equal(h2.dispSel.clicked, 1);
});

test('retries loading /zones.json on click or focus if an earlier load failed, without duplicate in-flight fetches', async () => {
  let rejectFirst;
  let attempt = 0;
  const h = harness({
    zone: 'America/New_York',
    zonesImpl: () => {
      attempt++;
      if (attempt === 1) return new Promise((_, rej) => { rejectFirst = rej; });
      return ['America/New_York', 'Europe/London'];
    },
  });

  const p1 = h.context.loadZones();
  // second call while first is in-flight reuses the pending promise
  h.globeBtn.onclick();
  assert.equal(h.zoneFetches, 1);

  rejectFirst(new Error('offline'));
  await p1;
  assert.equal(h.context.zonesLoaded, false);

  // clicking indicator or focusing select retries after failure
  h.globeBtn.onclick();
  assert.equal(h.zoneFetches, 2);
  await flush();
  await flush();
  assert.equal(h.context.zonesLoaded, true);
  assert.equal(h.dispSel.options.some(o => o.value === 'Europe/London'), true);

  // once loaded, further clicks do not refetch
  h.globeBtn.onclick();
  h.dispSel.dispatch('mousedown');
  assert.equal(h.zoneFetches, 2);
});

test('syncDispZone seeds the current zone before /zones.json arrives and keeps unknown zones without duplicates', async () => {
  const h = harness({ zone: 'America/New_York' });
  h.context.syncDispZone();
  assert.equal(h.dispSel.value, 'America/New_York');
  assert.equal(h.dispSel.options.length, 1);
  assert.match(h.globeBtn.title, /America\/New_York/);

  await h.context.loadZones();
  assert.equal(h.dispSel.value, 'America/New_York');
  assert.equal(h.dispSel.options.filter(o => o.value === 'America/New_York').length, 1);

  // unknown configured zone is preserved as a kept option
  const hUnknown = harness({ zone: 'Mars/Olympus_Mons' });
  await hUnknown.context.loadZones();
  assert.equal(hUnknown.dispSel.value, 'Mars/Olympus_Mons');
  assert.equal(hUnknown.dispSel.options.filter(o => o.value === 'Mars/Olympus_Mons').length, 1);
});

test('changing #zone-sel updates indicator title/aria-label and reverts cleanly on failed poke', async () => {
  const h = harness({ zone: '' });
  await h.context.loadZones();
  assert.match(h.globeBtn.title, /UTC/);

  h.dispSel.value = 'Europe/London';
  h.dispSel.onchange();
  assert.deepEqual(JSON.parse(JSON.stringify(h.pokes)), [{ action: 'config', zone: 'Europe/London' }]);
  assert.equal(h.context.CFG.zone, 'Europe/London');
  assert.equal(h.mkfmts, 1);
  assert.equal(h.loads, 1);
  assert.match(h.globeBtn.title, /Europe\/London/);
  assert.match(h.globeBtn.getAttribute('aria-label'), /Europe\/London/);
  assert.equal(h.zoneSel.options[0].textContent, 'Calendar default (Europe/London)');

  h.setPokeOk(false);
  h.dispSel.value = 'Asia/Tokyo';
  h.dispSel.onchange();
  assert.equal(h.context.CFG.zone, 'Europe/London');
  assert.equal(h.dispSel.value, 'Europe/London');
  assert.match(h.globeBtn.title, /Europe\/London/);
});

test('first-time UTC toast still adopts the browser timezone via adoptBrowserZone', async () => {
  const h = harness({ zone: '', browserZone: 'America/New_York' });
  await h.context.loadZones();
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0].text, /America\/New_York/);

  h.toasts[0].undo();
  assert.equal(h.context.CFG.zone, 'America/New_York');
  assert.equal(h.dispSel.value, 'America/New_York');
  assert.deepEqual(JSON.parse(JSON.stringify(h.pokes)), [{ action: 'config', zone: 'America/New_York' }]);
});

test('when /config.json fails during boot, zones do not auto-load and loading zones later shows no toast and sends no poke', async () => {
  const h = harness({
    boot: true,
    browserZone: 'America/New_York',
    configImpl: () => Promise.reject(new Error('offline')),
  });
  await flush();
  await flush();

  assert.equal(h.configFetches, 1);
  assert.equal(h.context.configLoaded, false);
  assert.equal(h.zoneFetches, 0);
  assert.equal(h.dispSel.value, 'none');
  assert.equal(h.toasts.length, 0);
  assert.equal(h.pokes.length, 0);

  // user clicks header globe indicator -> loads zones lazily, still no toast/poke and cal-zone-asked stays unset
  h.globeBtn.onclick();
  await flush();
  await flush();

  assert.equal(h.zoneFetches, 1);
  assert.equal(h.context.zonesLoaded, true);
  assert.equal(h.dispSel.options.some(o => o.value === 'America/New_York'), true);
  assert.equal(h.toasts.length, 0);
  assert.equal(h.pokes.length, 0);
  assert.equal(h.context.localStorage.getItem('cal-zone-asked'), null);
});

test('when /config.json succeeds with empty zone during boot, zones load once and offer the browser zone toast', async () => {
  const h = harness({
    boot: true,
    browserZone: 'America/New_York',
    configImpl: async () => ({ zone: '', ball: 'test', ship: '~zod', title: 'Calendar' }),
  });
  await flush();
  await flush();

  assert.equal(h.configFetches, 1);
  assert.equal(h.context.configLoaded, true);
  assert.equal(h.zoneFetches, 1);
  assert.equal(h.context.zonesLoaded, true);
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0].text, /America\/New_York/);
  assert.equal(h.context.localStorage.getItem('cal-zone-asked'), '1');
});
