// calendar client: projections (month / week / 4-day / 3-day / day / tasks) of one
// window.json contract, all display projected into the calendar's
// configured zone (UTC until one is set, the zone new events get).

var API = '/grubbery/api';
var CAL = '/apps/calendar';
var CFG = { zone: '', ball: '', title: 'Calendar' };

var WD = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
var WDS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
var MN = ['January','February','March','April','May','June','July',
          'August','September','October','November','December'];
var MS_DAY = 864e5;

var state = { view: 'month', y: 0, m: 0, d: 0 };
var zfmt = null;
var nowTimer = null;

// ---- zone projection ----------------------------------------------

function mkfmt() { zfmt = zoneFmt(CFG.zone || 'UTC'); }

// one formatter per zone; an unknown zone falls back to UTC
var FMTS = {};
function zoneFmt(zone) {
  if (!FMTS[zone]) {
    var opts = { year: 'numeric', month: '2-digit', day: '2-digit',
                 hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    try { FMTS[zone] = new Intl.DateTimeFormat('en-CA', Object.assign({ timeZone: zone }, opts)); }
    catch (e) { FMTS[zone] = new Intl.DateTimeFormat('en-CA', Object.assign({ timeZone: 'UTC' }, opts)); }
  }
  return FMTS[zone];
}

function parts(ms, fmt) {
  var p = {};
  (fmt || zfmt).formatToParts(ms).forEach(function(x) { p[x.type] = x.value; });
  return { y: +p.year, m: +p.month, d: +p.day,
           hh: +p.hour % 24, mm: +p.minute,
           ths: p.hour, tms: p.minute };
}

function serial(y, m, d) { return Date.UTC(y, m - 1, d) / MS_DAY; }
function unserial(s) {
  var dt = new Date(s * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
function pserial(p) { return serial(p.y, p.m, p.d); }

// storage can be blocked; the clock format is only a convenience
var H12 = false;
try { H12 = localStorage.getItem('cal-h12') === '1'; } catch (e) {}
function fmtTime(p) {
  if (!H12) return p.ths + ':' + p.tms;
  var h = p.hh % 12 || 12;
  return h + ':' + p.tms + (p.hh < 12 ? 'a' : 'p');
}
function fmtTimeLong(p) {
  if (!H12) return p.ths + ':' + p.tms;
  var h = p.hh % 12 || 12;
  return h + ':' + p.tms + (p.hh < 12 ? ' AM' : ' PM');
}
function fmtHour(h) {
  if (!H12) return ('0' + h).slice(-2) + ':00';
  return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM');
}
function fmtDate(p) {
  var dow = (new Date(pserial(p) * MS_DAY).getUTCDay() + 6) % 7;
  return WDS[dow] + ', ' + MN[p.m - 1].slice(0, 3) + ' ' + p.d;
}

// a moment as Settings shows it: in the calendar's zone, like the views
function stamp(ms) { var p = parts(ms); return fmtDate(p) + ', ' + fmtTime(p); }

// ISO 8601 week number: the week of its Thursday, weeks start Monday
function isoWeek(ser) {
  var dow = (new Date(ser * MS_DAY).getUTCDay() + 6) % 7;
  var thu = ser - dow + 3;
  var y = new Date(thu * MS_DAY).getUTCFullYear();
  var jan1 = Date.UTC(y, 0, 1) / MS_DAY;
  return Math.floor((thu - jan1) / 7) + 1;
}

// ---- data ---------------------------------------------------------

// per-event computation walls: [{id, name, stop}] where an event's
// occurrence walk was capped short of the requested range
var CAPS = [];
// the calendars, from calendars.json: id -> {name, color, readonly}
var CALS = {};
function calColor(id) { var c = CALS[id]; return (c && c.color) || ''; }
function calReadonly(id) { var c = CALS[id]; return !!(c && c.readonly); }
// pick a writable calendar id: kept if still writable, else default, else first writable
function pickCal(cals, kept) {
  if (kept && cals[kept] && !cals[kept].readonly) return kept;
  if (cals['default'] && !cals['default'].readonly) return 'default';
  var keys = Object.keys(cals);
  for (var i = 0; i < keys.length; i++) {
    if (!cals[keys[i]].readonly) return keys[i];
  }
  return '';
}
// a color from another ship or service goes into style: only a hex one
function safeColor(c) { return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : ''; }

// JSON from the ship; a refusal is an error, not an empty answer
function getJSON(path) {
  return fetch(CAL + path).then(function(r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
}
function postJSON(path, body) {
  return fetch(CAL + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {})
  });
}

// the calendars as last asked for: the views wait on them, so a row
// takes its calendar's color and read-only flag
var calsReady = Promise.resolve();
var calsSeq = 0;
function loadCals() {
  var seq = ++calsSeq;
  calsReady = getJSON('/calendars.json')
    .then(function(list) {
      // an older answer after a newer one is not drawn over it
      if (seq !== calsSeq) return;
      CALS = {};
      var sel = document.getElementById('f-cal'), tsel = document.getElementById('task-cal'), isel = document.getElementById('imp-cal');
      // an open form keeps the calendar it shows: saved, a menu reset to
      // default would move the event there (off Google, if it was there).
      // An edit opened before the first list has no option to show, so
      // its event's own calendar is the one kept
      var editing = back.classList.contains('open') && editCtx && editCtx.home;
      var kept = [editing ? editCtx.home : sel.value, tsel.value, isel.value];
      sel.innerHTML = ''; tsel.innerHTML = ''; isel.innerHTML = '';
      (list || []).forEach(function(c) {
        c.color = safeColor(c.color);
        CALS[c.id] = c;
        if (c.readonly) return;
        [sel, tsel, isel].forEach(function(el) {
          var o = document.createElement('option');
          o.value = c.id; o.textContent = c.name || c.id;
          el.appendChild(o);
        });
      });
      [sel, tsel, isel].forEach(function(el, i) {
        el.value = pickCal(CALS, kept[i]);
      });
      if (back.classList.contains('open') && !editCtx && !colorTouched && sel.value) {
        fColor.value = hex6(calColor(sel.value));
      }
      if (typeof renderCallUI === 'function' && back && back.classList.contains('open')) renderCallUI();
      if (typeof syncCallPrompt === 'function') syncCallPrompt();
    })
    .catch(function() {});
  // the views wait on this: a request that never answers holds them 4 s,
  // and they draw without calendar colors, then again once it answers
  var slow = false, got = calsReady;
  calsReady = Promise.race([got, new Promise(function(r) { setTimeout(function() { slow = true; r(); }, 4000); })]);
  got.then(function() { if (slow) refresh(); });
  return calsReady;
}

// a failed load says so in the header rather than drawing an empty
// calendar, which would look like every event was deleted
function loadFailed(e) {
  document.getElementById('load-err').textContent = 'Could not load (' + e.message + ')';
}

function fetchWindow(fromMs, toMs, cb) {
  Promise.all([getJSON('/window.json?from=' + fromMs + '&to=' + toMs + (state.tag ? '&tag=' + encodeURIComponent(state.tag) : '')), calsReady])
    .then(function(got) {
      var res = got[0];
      var rows = res.rows || [];
      CAPS = (res.caps || []).map(function(cp) {
        var m = cp.meta || {};
        return { id: cp.id, name: m.name || '', color: safeColor(m.color), stop: cp.stop };
      });
      // meta rides as an object; flatten the display keys onto the row
      rows.forEach(function(r) {
        var m = r.meta || {};
        r.name = m.name || '';
        r.note = noteText(m.note);
        r.location = m.location || '';
        r.conference = m.conference || '';
        r.guests = objs(m.guests).concat(objs(m.ships));
        r.host = m.host || '';
        r.organizer = m.organizer || null;
        r.color = safeColor(m.color) || calColor(r.cal) || '';
        r.tags = m.tags || [];
        r.alarms = r.alarms || [];
      });
      cb(rows);
    })
    .catch(function(e) { loadFailed(e); cb(null); });
}

// a note from Google is often HTML: its text for display, a link's
// address kept beside its words. Parsed, never put in the page as HTML
function noteText(s) {
  if (typeof s !== 'string') return '';
  // a link or address in angle brackets (Outlook, Teams) is text, not a tag
  s = s.replace(/<((?:https?|mailto):[^<>\s]+|[^<>\s@]+@[^<>\s]+)>/gi, ' $1 ');
  // HTML only when it holds a tag HTML has: "bring <snacks>" is text
  if (!/<!--|<\/?(a|b|i|u|s|p|br|hr|div|span|ul|ol|li|strong|em|font|small|sub|sup|center|table|tr|td|th|h[1-6]|img|html|body|blockquote|pre|code|o:p)\b[^>]*>/i.test(s)) return s.trim();
  var doc = new DOMParser().parseFromString(s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '$&\n'), 'text/html');
  doc.querySelectorAll('a[href]').forEach(function(a) {
    var href = a.getAttribute('href');
    if (/^https?:\/\//i.test(href) && a.textContent.trim() !== href) a.textContent += ' (' + href + ')';
  });
  return doc.body.textContent.trim();
}
// text with its http(s) links made links, built node by node
function linkify(el, text) {
  el.textContent = '';
  text.split(/(https?:\/\/[^\s<>"()]*[^\s<>"().,;:!?])/i).forEach(function(bit, i) {
    if (!(i % 2)) { if (bit) el.appendChild(document.createTextNode(bit)); return; }
    var a = document.createElement('a');
    a.href = bit; a.textContent = bit; a.target = '_blank'; a.rel = 'noopener noreferrer';
    el.appendChild(a);
  });
}

function capsOn(ser) {
  return CAPS.filter(function(cp) {
    return pserial(msToUTC(cp.stop)) === ser;
  });
}

function capChip(cp) {
  var mk = document.createElement('div');
  mk.className = 'chip cap-chip';
  mk.textContent = '⇥ ' + cp.name + ' · computed to here';
  hoverTip(mk,
    '"' + cp.name + '" continues past this day, but only its first 10,000 ' +
    'occurrences have been computed — they end here. The series itself has no end.');
  return mk;
}

// fixed-position hover tooltip — unclippable by cell overflow
function hoverTip(el, text) {
  el.addEventListener('mouseenter', function() {
    var t = document.createElement('div');
    t.id = 'tipbox';
    t.textContent = text;
    document.body.appendChild(t);
    var r = el.getBoundingClientRect();
    t.style.left = Math.min(r.left, window.innerWidth - 260) + 'px';
    t.style.top = (r.top > 80 ? r.top - t.offsetHeight - 6 : r.bottom + 6) + 'px';
  });
  el.addEventListener('mouseleave', function() {
    var t = document.getElementById('tipbox');
    if (t) t.remove();
  });
}

function poke(body, cb) {
  fetch(API + '/poke/' + CFG.ball + '/calendar.calendar?blot=/json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function(r) { if (cb) cb(r.ok); },
          function() { if (cb) cb(false); });
}

// ---- layout helpers -----------------------------------------------

// a clickable element a keyboard can reach: focusable, a button to a
// screen reader, Enter and Space click it
function pressable(el, label) {
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  if (label) el.setAttribute('aria-label', label);
  el.addEventListener('keydown', function(e) {
    if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    var r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left, clientY: r.bottom }));
  });
  return el;
}

// a button that stays off while its request is out, so a double click
// sends one
function busy(btn, promise) {
  btn.disabled = true;
  var done = function() { btn.disabled = false; };
  promise.then(done, done);
  return promise;
}

// a task's due moment as a day: a date (UTC midnight) is that date, a
// moment the day it falls on in the calendar's zone
function dueParts(ms) { return ms % MS_DAY === 0 ? msToUTC(ms) : parts(ms); }

// the ship's flag: all-day, birthday and task rows; a timed event keeps
// its times however long it runs
function isAllDay(ev) { return !!ev.all; }
// guests from another ship or a feed: only the objects in a list
function objs(l) { return (Array.isArray(l) ? l : []).filter(function(g) { return g && typeof g === 'object'; }); }
// all-day events live in date-space: UTC parts, no zone projection
function evParts(ev, ms) { return ev.all ? msToUTC(ms) : parts(ms); }

// overlap packing: greedy column assignment within collision clusters
function pack(items) {
  items.sort(function(a, b) { return a.s - b.s || b.e - a.e; });
  var cols = [], cluster = null, clusters = [], maxEnd = -1;
  items.forEach(function(it) {
    if (cluster === null || it.s >= maxEnd) {
      cluster = { items: [], n: 0 };
      clusters.push(cluster);
      cols = [];
      maxEnd = -1;
    }
    var c = 0;
    while (c < cols.length && cols[c] > it.s) c++;
    cols[c] = it.e;
    it.col = c;
    cluster.items.push(it);
    cluster.n = Math.max(cluster.n, cols.length);
    maxEnd = Math.max(maxEnd, it.e);
  });
  clusters.forEach(function(cl) {
    cl.items.forEach(function(it) { it.ncols = cl.n; });
  });
}

// text on a color: near-black on a light one, white on a dark one, by
// WCAG luminance (Google's pale colors fail with white)
function ink(c) {
  var h = safeColor(c).slice(1);
  if (h.length < 6) h = h.replace(/./g, '$&$&');
  var l = [0, 2, 4].map(function(i) {
    var v = parseInt(h.substr(i, 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.19 ? '#111' : '#fff';
}

// the line the ship adds to a note when trunk makes a Talon call's link
// (app.hoon +talon-link-into), with the blank line before it. A call
// taken off or asked for again drops it, so a note never keeps a dead
// link or gains a second one
function dropJoinLine(note) {
  return (note || '').replace(/[\r\n]*^Join the call in any browser: https?:\/\/\S+$/gm, '').replace(/^[\r\n]+/, '');
}

// when Google Meet is chosen in the event dialog, explain what is
// missing (and link into Google setup when the account or a linked
// calendar is not ready) instead of silently doing nothing
function googleMeetPrompt(cat, call, calId, cals, google) {
  if (cat !== 'timed' || call !== 'meet') return null;
  var map = cals || {};
  var sel = calId ? map[calId] : null;
  var selGoogle = !!(sel && sel.kind === 'google' && !sel.readonly);
  var hasGoogle = Object.keys(map).some(function(id) {
    var c = map[id];
    return !!(c && c.kind === 'google' && !c.readonly);
  });
  if ((google && !google.connected) || (!google && !hasGoogle)) {
    return { kind: 'connect', text: 'Google Meet requires a connected Google account.', action: 'Connect Google account' };
  }
  if (!hasGoogle) {
    return { kind: 'link', text: 'Google Meet needs a linked Google calendar.', action: 'Link a Google calendar' };
  }
  if (!selGoogle) {
    return { kind: 'pick-cal', text: 'Choose a linked Google calendar below to add a Google Meet.', action: '' };
  }
  return null;
}

// ---- views --------------------------------------------------------

var VIEWS = ['month', 'week', '4day', '3day', 'day', 'tasks'];
function viewDays(view) {
  if (view === 'week') return 7;
  if (view === '4day') return 4;
  if (view === '3day') return 3;
  if (view === 'day') return 1;
  return 0;
}
function isTimeView(view) { return viewDays(view) > 0; }
function gridDaysFor(y, m, d, n) {
  var base = serial(y, m, d);
  if (n === 7) {
    var dow = (new Date(base * MS_DAY).getUTCDay() + 6) % 7;
    base -= dow;
  }
  var out = [];
  for (var i = 0; i < n; i++) out.push(unserial(base + i));
  return out;
}
function stepDate(view, y, m, d, dir) {
  if (view === 'month') {
    var nm = m - 1 + dir;
    return { y: y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 + 1, d: 1 };
  }
  var days = viewDays(view);
  if (!days) return { y: y, m: m, d: d };
  return unserial(serial(y, m, d) + dir * days);
}
function rangeLabel(days) {
  var a = days[0], b = days[days.length - 1];
  return MN[a.m - 1].slice(0, 3) + ' ' + a.d + (a.y === b.y ? '' : ', ' + a.y) + ' – ' +
    (a.m === b.m && a.y === b.y ? '' : MN[b.m - 1].slice(0, 3) + ' ') + b.d + ', ' + b.y;
}

// ---- modal pure helpers (tested in tests/js/event-modal.test.cjs) ----

function parseHHMM(str) {
  var m = /^(\d{1,2}):(\d{2})$/.exec((str || '').trim());
  if (!m) return null;
  var hh = +m[1], mm = +m[2];
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}
function formatHHMM(mins) {
  var m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}
function endTimeFromStartDur(startStr, durMin) {
  var s = parseHHMM(startStr);
  if (s === null) s = 9 * 60;
  var d = Math.max(0, Math.round(Number(durMin) || 0));
  var total = s + d;
  return { end: formatHHMM(total), extraDays: Math.floor(total / 1440) };
}
function durFromStartEnd(startStr, endStr) {
  var s = parseHHMM(startStr), e = parseHHMM(endStr);
  if (s === null || e === null) return null;
  if (e === s) return 0;
  return e > s ? e - s : e + 1440 - s;
}
function formatDurBadge(durMin) {
  var d = Math.max(0, Math.round(Number(durMin) || 0));
  if (d === 0) return 'Instant';
  var days = Math.floor(d / 1440), rem = d % 1440;
  var hrs = Math.floor(rem / 60), mins = rem % 60;
  var out = [];
  if (days) out.push(days + 'd');
  if (hrs) out.push(hrs + 'h');
  if (mins) out.push(mins + 'm');
  return out.join(' ');
}
function parseYmd(str) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((str || '').trim());
  if (!m) return null;
  var y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y: y, m: mo, d: d };
}
function endDateFromStartSpan(startYmd, spanDays) {
  var p = parseYmd(startYmd);
  if (!p) return '';
  var span = Math.max(1, Math.round(Number(spanDays) || 1));
  var e = unserial(serial(p.y, p.m, p.d) + span - 1);
  return e.y + '-' + ('0' + e.m).slice(-2) + '-' + ('0' + e.d).slice(-2);
}
function spanFromStartEndDates(startYmd, endYmd) {
  var a = parseYmd(startYmd), b = parseYmd(endYmd);
  if (!a || !b) return null;
  return serial(b.y, b.m, b.d) - serial(a.y, a.m, a.d) + 1;
}
function conferenceProvider(url, talonRoom) {
  var u = (url || '').trim();
  if (talonRoom || /\/join\/#/.test(u) || /\/apps\/trunk\/call\//i.test(u)) {
    return { kind: 'talon', label: 'Trunk / Groundwire call' };
  }
  if (/^https?:\/\/meet\.google\.com\b/i.test(u)) return { kind: 'meet', label: 'Google Meet' };
  if (/^https?:\/\/([\w-]+\.)?zoom\.us\b/i.test(u)) return { kind: 'zoom', label: 'Zoom meeting' };
  if (/^https?:\/\/teams\.microsoft\.com\b/i.test(u)) return { kind: 'teams', label: 'Microsoft Teams' };
  return { kind: 'link', label: 'Video call' };
}
function firstWritableGoogleCal(cals) {
  var keys = Object.keys(cals || {});
  for (var i = 0; i < keys.length; i++) {
    var c = cals[keys[i]];
    if (c && c.kind === 'google' && !c.readonly) return keys[i];
  }
  return '';
}

// ---- drag-and-drop rescheduling (pure helpers) --------------------

var DRAG_SNAP = 15;
var DRAG_THRESHOLD = 5;
var RR_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function msToUTC(ms) {
  var d = new Date(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
           hh: d.getUTCHours(), mm: d.getUTCMinutes() };
}
// a recurring series: timed or all-day with a repeating kind
function isSeries(ev) { return (ev.cat === 'timed' || ev.cat === 'allday') && ev.kind !== 'once'; }
// the kinds whose start carries the time of day; the rest day-floor
// it and take the time from their args
function timedStart(k) { return k === 'once' || k === 'every' || k === 'rrule'; }
// a wall clock in a given zone formatter, as a UTC moment
function fromWallIn(y, m, d, hh, mm, fmt) {
  var want = Date.UTC(y, m - 1, d, hh, mm), guess = want;
  for (var i = 0; i < 2; i++) { var p = parts(guess, fmt); guess += want - Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm); }
  return guess;
}

// only timed events on a writable calendar drag in the time grid
function canDragEvent(ev) {
  return !!ev && ev.cat === 'timed' && !ev.all && !calReadonly(ev.cal);
}

// which day column a pointer X falls in (clamped to first/last column)
function colIndexFromX(rects, clientX) {
  if (!rects || !rects.length) return 0;
  if (clientX <= rects[0].left) return 0;
  for (var i = 0; i < rects.length - 1; i++) {
    if (clientX < (rects[i].right + rects[i + 1].left) / 2) return i;
  }
  return rects.length - 1;
}

// snap a dragged block's drop point to the grid and recover the event's
// new start day serial and minute-of-day in the calendar's display zone
function dragTarget(sers, colIdx, yPx, grabY, sliceOffsetMin, snap) {
  snap = snap || DRAG_SNAP;
  var ci = Math.max(0, Math.min(sers.length - 1, colIdx));
  var rawSliceMin = yPx - (grabY || 0);
  var snappedSliceMin = Math.round(rawSliceMin / snap) * snap;
  var sliceMin = Math.max(0, Math.min(1440 - snap, snappedSliceMin));
  var totalMin = sliceMin - (sliceOffsetMin || 0);
  var dayShift = Math.floor(totalMin / 1440);
  var startMin = ((totalMin % 1440) + 1440) % 1440;
  return {
    ser: sers[ci] + dayShift,
    min: startMin,
    colIdx: ci,
    sliceMin: sliceMin
  };
}

// convert a display-zone (day serial, minute-of-day) to the wall-clock
// ms expected by the ship in the event's own timezone
function wallMsInZone(ser, min, evZone, dispZone) {
  var dt = unserial(ser);
  var hh = Math.floor(min / 60), mm = min % 60;
  var dz = dispZone || 'UTC';
  var ez = (!evZone || evZone === 'none') ? 'UTC' : evZone;
  if (ez === dz) return Date.UTC(dt.y, dt.m - 1, dt.d, hh, mm);
  var instant = fromWallIn(dt.y, dt.m, dt.d, hh, mm, zoneFmt(dz));
  var ep = parts(instant, zoneFmt(ez));
  return Date.UTC(ep.y, ep.m - 1, ep.d, ep.hh, ep.mm);
}

// shift an RRULE text for a series-wide drag move; returns {ok, rrule}.
// Same-day time changes keep any RRULE intact; cross-day shifts only
// rewrite simple daily or single-weekday weekly rules.
function shiftRruleForMove(rrule, deltaDays, newDow) {
  if (!deltaDays) return { ok: true, rrule: rrule };
  if (!rrule || typeof rrule !== 'string') return { ok: false };
  var kvs = rrule.split(';').filter(Boolean);
  var map = {};
  for (var i = 0; i < kvs.length; i++) {
    var eq = kvs[i].indexOf('=');
    if (eq <= 0) return { ok: false };
    map[kvs[i].slice(0, eq).toUpperCase()] = kvs[i].slice(eq + 1).toUpperCase();
  }
  if (map.UNTIL) return { ok: false };
  if (map.INTERVAL && map.INTERVAL !== '1') return { ok: false };
  var freq = map.FREQ;
  var allowed = ['FREQ', 'COUNT', 'INTERVAL', 'WKST'];
  if (freq === 'WEEKLY') allowed.push('BYDAY');
  var keys = Object.keys(map);
  for (var j = 0; j < keys.length; j++) {
    if (allowed.indexOf(keys[j]) < 0) return { ok: false };
  }
  if (freq === 'DAILY') return { ok: true, rrule: rrule };
  if (freq === 'WEEKLY') {
    if (!map.BYDAY) return { ok: true, rrule: rrule };
    var days = map.BYDAY.split(',');
    if (days.length !== 1 || RR_CODES.indexOf(days[0]) < 0) return { ok: false };
    var nextCode = RR_CODES[newDow];
    var updated = kvs.map(function(kv) {
      var eq2 = kv.indexOf('=');
      return kv.slice(0, eq2).toUpperCase() === 'BYDAY' ? 'BYDAY=' + nextCode : kv;
    }).join(';');
    return { ok: true, rrule: updated };
  }
  return { ok: false };
}

function canShiftSeries(d, deltaDays) {
  if (!d || !isSeries(d)) return false;
  if (!deltaDays) return true;
  if (d.kind === 'rrule') return shiftRruleForMove((d.args || {}).rrule, deltaDays, 0).ok;
  if (d.kind === 'daily') return true;
  if (d.kind === 'weekly') return Array.isArray((d.args || {}).days) && d.args.days.length === 1;
  return false;
}

// build the ship poke (and optional undo poke) to reschedule event `d`
// (from event.json) from occurrence instant `occMs` to `(targetSer, targetMin)`
// in `dispZone`. Alarms are omitted so the ship keeps them intact.
function buildMovePoke(d, occMs, targetSer, targetMin, scope, dispZone, idx) {
  var evZone = d.zone || 'none';
  var ez = evZone === 'none' ? 'UTC' : evZone;
  var newStartMs = wallMsInZone(targetSer, targetMin, evZone, dispZone);
  var durMs = d.fin === 'to'
    ? Math.max(0, (d.end_ms || 0) - (d.start_ms || 0))
    : Math.max(0, (d.dur_min || 0) * 6e4);
  var durMin = Math.max(0, Math.round(durMs / 6e4));
  var meta = Object.assign({}, d.meta || {});

  function withFin(body, startMs, isOnce) {
    if (isOnce && d.fin === 'to') {
      body.fin = 'to';
      body.end_ms = startMs + durMs;
    } else {
      body.fin = 'dur';
      body.dur_min = durMin;
    }
    return body;
  }

  if (!isSeries(d)) {
    var body = withFin({
      action: 'edit-event',
      id: d.id,
      home: d.cal,
      cal: d.cal,
      cat: 'timed',
      kind: 'once',
      start_ms: newStartMs,
      zone: evZone,
      meta: meta
    }, newStartMs, true);
    var undo = withFin({
      action: 'edit-event',
      id: d.id,
      home: d.cal,
      cal: d.cal,
      cat: 'timed',
      kind: 'once',
      start_ms: d.start_ms,
      zone: evZone,
      meta: meta
    }, d.start_ms, true);
    return { poke: body, undo: undo };
  }

  var effScope = scope || 'only';
  if (effScope === 'following' && !idx) effScope = 'all';

  if (effScope === 'only') {
    var only = withFin({
      action: 'edit-at',
      id: d.id,
      home: d.cal,
      at_ms: occMs,
      cat: 'timed',
      kind: 'once',
      start_ms: newStartMs,
      zone: evZone,
      meta: meta
    }, newStartMs, true);
    return { poke: only, undo: null };
  }

  var op = parts(occMs, zoneFmt(ez));
  var oldOccSer = serial(op.y, op.m, op.d);
  var np = msToUTC(newStartMs);
  var newSer = serial(np.y, np.m, np.d);
  var deltaDays = newSer - oldOccSer;
  var newDow = (new Date(newSer * MS_DAY).getUTCDay() + 6) % 7;
  var newMin = np.hh * 60 + np.mm;

  var args = Object.assign({}, d.args || {});
  if (d.kind === 'rrule') {
    var shifted = shiftRruleForMove(args.rrule, deltaDays, newDow);
    if (!shifted.ok) return null;
    args.rrule = shifted.rrule;
  } else if (d.kind === 'weekly') {
    if (deltaDays) {
      if (!Array.isArray(args.days) || args.days.length !== 1) return null;
      args.days = [WD[newDow]];
    }
    args.at = newMin;
  } else if (d.kind === 'daily') {
    args.at = newMin;
  } else if (!timedStart(d.kind)) {
    if (deltaDays) return null;
    args.at = newMin;
  } else if (deltaDays) {
    return null;
  }

  var baseStartMs;
  if (effScope === 'all') {
    var sp = msToUTC(d.start_ms);
    var shiftedBase = unserial(serial(sp.y, sp.m, sp.d) + deltaDays);
    baseStartMs = timedStart(d.kind)
      ? Date.UTC(shiftedBase.y, shiftedBase.m - 1, shiftedBase.d, np.hh, np.mm)
      : Date.UTC(shiftedBase.y, shiftedBase.m - 1, shiftedBase.d);
  } else {
    baseStartMs = timedStart(d.kind)
      ? newStartMs
      : Date.UTC(np.y, np.m - 1, np.d);
  }

  var res = withFin({
    action: effScope === 'following' ? 'split-event' : 'edit-event',
    id: d.id,
    home: d.cal,
    cal: d.cal,
    cat: 'timed',
    kind: d.kind,
    start_ms: baseStartMs,
    args: args,
    zone: evZone,
    meta: meta
  }, baseStartMs, false);

  if (effScope === 'following') {
    res.idx = idx;
    if (d.count > 0) res.count = Math.max(1, d.count - (d.before || 0));
  } else if (d.count > 0) {
    res.count = d.count;
  }
  return { poke: res, undo: null };
}

// ---- shared chrome ------------------------------------------------

var label = document.getElementById('month-label');
var pop = document.getElementById('pop');
var popTarget = null;

var popOpener = null;
function showPop(ev, x, y) {
  if (!pop.contains(document.activeElement)) popOpener = document.activeElement;
  popTarget = ev;
  document.getElementById('pop-name').textContent = ev.name;
  document.getElementById('pop-dot').style.background = ev.color || '#4a6a8a';
  var s = parts(ev.l), e = parts(ev.r);
  var sameDay = pserial(s) === pserial(e);
  var text;
  if (ev.cat === 'todo') {
    text = (ev.due_ms ? 'Due ' + fmtDate(dueParts(ev.due_ms)) : ev.l ? 'Due ' + fmtDate(msToUTC(ev.l)) : 'No due date') + (ev.done ? ' · done' : '')
      + (ev.priority ? ' · ' + priBand(ev.priority) + ' priority' : '');
  } else if (isAllDay(ev)) {
    var as = evParts(ev, ev.l);
    var last = evParts(ev, Math.max(ev.l, ev.r - 1));
    text = pserial(as) === pserial(last)
      ? fmtDate(as) + ' · All day'
      : fmtDate(as) + ' – ' + fmtDate(last) + ' · All day';
  } else if (ev.l === ev.r) {
    text = fmtDate(s) + ' · ' + fmtTimeLong(s);
  } else if (sameDay) {
    text = fmtDate(s) + ' · ' + fmtTimeLong(s) + ' – ' + fmtTimeLong(e);
  } else {
    text = fmtDate(s) + ' ' + fmtTimeLong(s) + ' – ' + fmtDate(e) + ' ' + fmtTimeLong(e);
  }
  document.getElementById('pop-time').textContent = text;
  var pc = document.getElementById('pop-cal');
  pc.textContent = CALS[ev.cal] ? CALS[ev.cal].name || ev.cal : '';
  pc.style.display = pc.textContent ? '' : 'none';
  document.getElementById('pop-alarms').textContent =
    (ev.alarms || []).length ? 'Reminders: ' + ev.alarms.map(function(a) { return alarmText(a, ev.cat); }).join(', ') : '';
  var note = document.getElementById('pop-note');
  linkify(note, ev.note || '');
  note.style.display = ev.note ? '' : 'none';
  var where = document.getElementById('pop-where');
  where.textContent = ev.location || '';
  where.style.display = ev.location ? '' : 'none';
  // the join link: the event's conference, else a location that is a
  // link. Only http(s), since a peer's share or a feed can carry anything
  var join = [ev.conference, ev.location].filter(function(u) { return /^https?:\/\/\S+$/i.test(u || ''); })[0];
  // it says where it goes: a peer's link can name any host
  var pj = document.getElementById('pop-join');
  pj.style.display = join ? '' : 'none';
  if (join) {
    pj.href = join; pj.title = join;
    try { pj.textContent = 'Join (' + new URL(join).hostname + ')'; } catch (e) { pj.textContent = 'Join'; }
  }
  // the guests and their answers, the owner's own answer as buttons
  var gl = document.getElementById('pop-guests');
  var others = (ev.guests || []).filter(function(g) { return !g.self; });
  gl.textContent = others.length ? 'Guests: ' + others.map(function(g) {
    return (g.name || g.email || g.ship) + ' (' + (GUEST_ST[g.status] || 'no answer') + ')';
  }).join(', ') : '';
  if (ev.host) gl.textContent = 'From ' + ev.host + (gl.textContent ? '. ' + gl.textContent : '');
  gl.style.display = gl.textContent ? '' : 'none';
  var me = (ev.guests || []).filter(function(g) { return g.self; })[0];
  var rs = document.getElementById('pop-rsvp');
  rs.style.display = me && !calReadonly(ev.cal) ? '' : 'none';
  rs.querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', !!me && me.status === b.dataset.st); });
  var pt = document.getElementById('pop-tags');
  pt.textContent = '';
  (ev.tags || []).forEach(function(t) { var sp = document.createElement('span'); sp.textContent = '#' + t; pt.appendChild(sp); });
  pt.style.display = (ev.tags || []).length ? '' : 'none';
  var series = isSeries(ev);
  // a calendar shared with us read-only takes no edits; offer none
  var ro = calReadonly(ev.cal);
  document.getElementById('pop-edit').style.display = ro ? 'none' : '';
  document.getElementById('pop-skip').style.display = series && !ro ? '' : 'none';
  var pd = document.getElementById('pop-done');
  pd.style.display = ev.cat === 'todo' && !ro ? '' : 'none';
  pd.textContent = ev.done ? 'Reopen' : 'Done';
  var pdel = document.getElementById('pop-del');
  pdel.style.display = ro ? 'none' : '';
  pdel.textContent = series ? 'Delete series' : 'Delete';
  pop.classList.remove('hidden');
  // its real size: guests, answers and a note make it tall (CSS caps it
  // at the window and lets it scroll)
  pop.style.left = Math.max(8, Math.min(x, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(y, window.innerHeight - pop.offsetHeight - 8)) + 'px';
  pop.focus({ preventScroll: true });
}
// focus goes back to the chip that opened it, unless it has moved on
function hidePop() {
  var inside = pop.contains(document.activeElement);
  pop.classList.add('hidden'); popTarget = null;
  if (inside && popOpener && document.contains(popOpener)) popOpener.focus();
}
// Tab stays inside an open dialog
function trapTab(box) {
  box.addEventListener('keydown', function(e) {
    if (e.key !== 'Tab') return;
    var f = [].filter.call(box.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex="0"]'),
      function(el) { return !el.disabled && el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
trapTab(pop);
var GUEST_ST = { accepted: 'going', tentative: 'maybe', declined: 'not going', 'needs-action': 'no answer' };
document.querySelectorAll('#pop-rsvp button').forEach(function(b) {
  b.onclick = function() {
    var t = popTarget;
    if (!t) return;
    // a copy of another ship's invitation answers its host
    if (t.host) {
      answerInvite({ key: t.host + '/' + t.id, status: b.dataset.st, cal: t.cal })
        .then(function() { hidePop(); afterChange(); }, function() {});
      return;
    }
    poke({ action: 'rsvp', id: t.id, home: t.cal, status: b.dataset.st }, function(ok) {
      if (!ok) { toast('The ship did not answer: your answer to "' + t.name + '" was not sent'); return; }
      hidePop(); afterChange();
    });
  };
});
// the guests field shows the guests with an email, the owner left out
function guestText(gs) {
  return (gs || []).filter(function(g) { return (g.email || g.ship) && !g.self; }).map(function(g) { return g.email || g.ship; }).join(', ');
}
// after a change: the view and the tag list (a change may add a tag)
function refresh() { loadTags(); load(); }
// a poke is acknowledged before the ship reads it: look soon, and again
// once a busy ship has caught up.
// ponytail: fixed timers; poll the calendar's seq in calendars.json if a
// busy ship still shows stale after 2 s
function afterChange() { setTimeout(load, 400); setTimeout(refresh, 2000); }
// an answer to another ship's invitation. The ship says whether the
// copy went on the calendar
function answerInvite(body) {
  return postJSON('/invites/answer', body)
    .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d) { if (!d.ok) toast('Answer kept, but the event could not go on that calendar'); return d; },
          function(e) { toast('Could not answer (' + e.message + ')'); throw e; });
}

document.getElementById('pop-done').onclick = function() {
  if (!popTarget) return;
  var t = popTarget;
  poke({ action: 'done-event', id: t.id, home: t.cal, done: !t.done }, function(ok) {
    if (!ok) toast('The ship did not answer: "' + t.name + '" is unchanged');
    afterChange();
  });
  hidePop();
};

document.getElementById('pop-close').onclick = hidePop;
document.getElementById('pop-skip').onclick = function() {
  if (!popTarget) return;
  // by its start, not its index: the ship counts, so a stale view
  // cannot skip the wrong occurrence
  var t = popTarget;
  poke({ action: 'skip-at', id: t.id, home: t.cal, start_ms: t.l }, function(ok) {
    if (!ok) { toast('The ship did not answer: "' + t.name + '" is unchanged'); return; }
    toast('Deleted "' + t.name + '" on ' + fmtDate(evParts(t, t.l)) + '.', function() {
      poke({ action: 'unskip-at', id: t.id, home: t.cal, start_ms: t.l }, afterChange);
    });
    afterChange();
  });
  hidePop();
};

// a note at the foot of the page, with an undo for the change it names
var toastTimer = null;
function toast(text, undo, label) {
  var el = document.getElementById('toast');
  document.getElementById('toast-text').textContent = text;
  var b = document.getElementById('toast-undo');
  b.style.display = undo ? '' : 'none';
  b.textContent = label || 'Undo';
  b.onclick = function() { el.classList.add('hidden'); if (undo) undo(); };
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function() { el.classList.add('hidden'); }, 8000);
}
document.getElementById('pop-del').onclick = function() {
  if (!popTarget) return;
  var q = !isSeries(popTarget)
    ? 'Delete "' + popTarget.name + '"?'
    : 'Delete "' + popTarget.name + '" and all its occurrences?';
  if (!confirm(q)) return;
  var t = popTarget;
  poke({ action: 'del-event', id: t.id, home: t.cal }, function(ok) {
    if (!ok) toast('The ship did not answer: "' + t.name + '" was not deleted');
    afterChange();
  });
  hidePop();
};
document.getElementById('pop-edit').onclick = function() {
  if (!popTarget) return;
  var t = popTarget, btn = this;
  // an event's form needs its rule from the ship; the button says it is
  // on its way
  btn.textContent = 'Opening…';
  busy(btn, getJSON('/event.json?id=' + encodeURIComponent(t.id) + '&cal=' + encodeURIComponent(t.cal || '') + '&idx=' + (t.idx || 0)))
    .then(function(d) {
            btn.textContent = 'Edit';
            // a form opened while this one was on its way is not overwritten
            if (back.classList.contains('open')) return;
            hidePop(); openEdit(d, t);
          },
          function(e) { btn.textContent = 'Edit'; loadFailed(e); });
};
document.addEventListener('click', function(e) {
  if (!pop.classList.contains('hidden') &&
      !pop.contains(e.target) && !e.target.closest('.chip') &&
      !e.target.closest('.blk')) hidePop();
});

function chipEl(ev, cont) {
  var chip = document.createElement('div');
  chip.className = 'chip' + (cont ? ' cont' : '') + (ev.cat === 'todo' && ev.done ? ' todo-done' : '');
  chip.style.background = ev.color || '#4a6a8a';
  chip.style.color = ink(ev.color || '#4a6a8a');
  var nm = ev.cat === 'todo' ? (ev.done ? '☑ ' : '☐ ') + (ev.priority && ev.priority <= 4 ? '! ' : '') + ev.name : ev.name;
  chip.textContent = cont ? '· ' + nm
    : ev.all ? nm : fmtTime(parts(ev.l)) + ' ' + nm;
  chip.title = ev.name + (ev.note ? ' — ' + ev.note : '');
  chip.onclick = function(e) {
    e.stopPropagation();
    showPop(ev, e.clientX + 6, e.clientY + 6);
  };
  return pressable(chip);
}

// ---- month view ---------------------------------------------------

var grid = document.getElementById('grid');
var narrow = window.matchMedia('(max-width: 600px)');
document.getElementById('dow-row').innerHTML =
  '<div class="dow wk-stub"></div>' +
  WDS.map(function(d) { return '<div class="dow">' + d + '</div>'; }).join('');

function monthCells() {
  var first = serial(state.y, state.m, 1);
  var dow = (new Date(first * MS_DAY).getUTCDay() + 6) % 7;
  var out = [];
  for (var i = 0; i < 42; i++) out.push(unserial(first - dow + i));
  return out;
}

function renderMonth(rows) {
  var byDay = {};
  // only the 42 days on screen: an event spanning years (a DURATION of
  // P99999999D from a feed or a peer) must not walk every one of them
  var cells = monthCells();
  var lo = serial(cells[0].y, cells[0].m, cells[0].d), hi = lo + 41;
  rows.forEach(function(ev) {
    var s = pserial(evParts(ev, ev.l));
    var e = pserial(evParts(ev, Math.max(ev.l, ev.r - 1)));
    for (var d = Math.max(s, lo), first = d === s; d <= Math.min(e, hi); d++, first = false) {
      (byDay[d] = byDay[d] || []).push({ ev: ev, cont: !first });
    }
  });
  var today = pserial(parts(Date.now()));
  grid.innerHTML = '';
  monthCells().forEach(function(c, i) {
    var ser = serial(c.y, c.m, c.d);
    if (i % 7 === 0) {
      var wk = document.createElement('div');
      wk.className = 'wknum';
      wk.textContent = isoWeek(ser);
      wk.title = 'Week ' + isoWeek(ser);
      wk.onclick = function() {
        state.view = 'week'; state.y = c.y; state.m = c.m; state.d = c.d; load();
      };
      grid.appendChild(pressable(wk));
    }
    var cell = document.createElement('div');
    cell.className = 'cell' + (c.m !== state.m ? ' other' : '') +
      (ser === today ? ' today' : '') +
      (ser === serial(state.y, state.m, state.d) ? ' axis' : '');
    var num = document.createElement('div');
    num.className = 'dnum';
    num.textContent = c.d;
    num.onclick = function(e) {
      e.stopPropagation();
      state.view = 'day'; state.y = c.y; state.m = c.m; state.d = c.d; load();
    };
    cell.appendChild(pressable(num, 'Open ' + fmtDate(c)));
    if (ser === today) cell.setAttribute('aria-current', 'date');
    cell.onclick = function(e) {
      if (e.target !== cell) return;
      // the second tap of a double tap on Save lands here after the form
      if (Date.now() - modalClosedAt < 400) return;
      // a phone's cells are too small for their chips: a tap opens the day
      if (narrow.matches) { state.view = 'day'; state.y = c.y; state.m = c.m; state.d = c.d; load(); return; }
      openModal({ date: c, kind: 'once' });
    };
    pressable(cell, (narrow.matches ? 'Open ' : 'New event on ') + fmtDate(c));
    (byDay[ser] || [])
      // carried-over days first, then all-day ones, then by start: an
      // all-day event's midnight is UTC, not this zone's
      .sort(function(a, b) { return (b.cont - a.cont) || (b.ev.all - a.ev.all) || (a.ev.l - b.ev.l); })
      .forEach(function(en) { cell.appendChild(chipEl(en.ev, en.cont)); });
    capsOn(ser).forEach(function(cp) { cell.appendChild(capChip(cp)); });
    grid.appendChild(cell);
  });
  clipCells();
}

// a day with more chips than fit hides the last ones behind "+N more",
// which opens the day. Measured all at once, then hidden all at once:
// a busy month lays out twice, not once per hidden chip
function clipCells() {
  var over = [].filter.call(grid.querySelectorAll('.cell'), function(cell) {
    return cell.querySelector('.chip') && cell.scrollHeight > cell.clientHeight;
  });
  if (!over.length) return;
  var cs = getComputedStyle(over[0]);
  var pad = parseFloat(cs.paddingBottom) || 0, gap = parseFloat(cs.rowGap) || 0;
  var mores = over.map(function(cell) {
    var more = document.createElement('div');
    more.className = 'more';
    more.textContent = '+0 more';   // a line to measure
    more.onclick = function(e) { e.stopPropagation(); cell.querySelector('.dnum').click(); };
    cell.appendChild(pressable(more));
    return more;
  });
  // the chips that end above the "+N more" line stay
  var keep = over.map(function(cell, i) {
    var floor = cell.getBoundingClientRect().top + cell.clientTop + cell.clientHeight - pad - gap - mores[i].offsetHeight;
    var chips = cell.querySelectorAll('.chip'), n = 0;
    while (n < chips.length && chips[n].getBoundingClientRect().bottom <= floor + 0.5) n++;
    return n;
  });
  over.forEach(function(cell, i) {
    var chips = cell.querySelectorAll('.chip');
    for (var j = keep[i]; j < chips.length; j++) chips[j].style.display = 'none';
    mores[i].textContent = '+' + (chips.length - keep[i]) + ' more';
  });
}
var monthRows = null;
// a resize (a phone's address bar, a dragged window) redraws once it settles
var resizeTimer = null;
window.addEventListener('resize', function() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(function() {
    if (state.view === 'month' && monthRows) renderMonth(monthRows);
  }, 150);
});

// ---- week / multi-day / day view ----------------------------------

var tgHead = document.getElementById('tg-head');
var tgAllday = document.getElementById('tg-allday');
var tgBody = document.getElementById('tg-body');
var tgScroll = document.getElementById('tg-scroll');
var timeRows = null;
var timeN = 0;
var dragState = null;
var dragEndedAt = 0;
var pendingMoves = 0;
var moveBack = document.getElementById('move-back');
var moveModal = document.getElementById('move-modal');
var moveCancelFn = null;
if (moveModal) trapTab(moveModal);
if (moveBack) backdropClose(moveBack, function() { closeMoveModal(true); });

function closeMoveModal(revert) {
  if (!moveBack || !moveBack.classList.contains('open')) return;
  moveBack.classList.remove('open');
  var fn = moveCancelFn;
  moveCancelFn = null;
  if (revert && fn) fn();
}

function openMoveModal(ev, origL, target, d, whenLong, onPick, onCancel) {
  if (!moveBack) { onPick('only'); return; }
  var evZone = d.zone || 'none';
  var ez = evZone === 'none' ? 'UTC' : evZone;
  var op = parts(origL, zoneFmt(ez));
  var newStartMs = wallMsInZone(target.ser, target.min, evZone, CFG.zone);
  var np = msToUTC(newStartMs);
  var deltaDays = serial(np.y, np.m, np.d) - serial(op.y, op.m, op.d);
  var shiftable = canShiftSeries(d, deltaDays);

  document.getElementById('move-title').textContent = 'Move "' + ev.name + '"?';
  document.getElementById('move-when').textContent = whenLong;

  var bOnly = document.getElementById('move-only');
  var bFol = document.getElementById('move-following');
  var bAll = document.getElementById('move-all');
  var bCan = document.getElementById('move-cancel');

  bFol.style.display = (shiftable && ev.idx > 0) ? '' : 'none';
  bAll.style.display = shiftable ? '' : 'none';

  moveCancelFn = onCancel;
  bOnly.onclick = function() { closeMoveModal(false); onPick('only'); };
  bFol.onclick = function() { closeMoveModal(false); onPick('following'); };
  bAll.onclick = function() { closeMoveModal(false); onPick('all'); };
  bCan.onclick = function() { closeMoveModal(true); };

  moveBack.classList.add('open');
  bOnly.focus();
}

function clearSelection() {
  if (window.getSelection) {
    var sel = window.getSelection();
    if (sel && sel.removeAllRanges) sel.removeAllRanges();
  }
}

function cancelDrag() {
  if (!dragState) return;
  var st = dragState;
  dragState = null;
  if (st.touchTimer) clearTimeout(st.touchTimer);
  if (st.scrollTimer) clearInterval(st.scrollTimer);
  window.removeEventListener('pointermove', st.onMove);
  window.removeEventListener('pointerup', st.onUp);
  window.removeEventListener('pointercancel', st.onCancel);
  window.removeEventListener('blur', st.onCancel);
  if (document.removeEventListener && st.onSelectStart) {
    document.removeEventListener('selectstart', st.onSelectStart);
  }
  if (tgScroll && st.onScroll) tgScroll.removeEventListener('scroll', st.onScroll);
  if (st.active) {
    dragEndedAt = Date.now();
    document.body.classList.remove('is-dragging');
    if (st.blk) st.blk.classList.remove('dragging-src');
    if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
    if (st.hlCol) st.hlCol.classList.remove('drop-target');
    if (st.hlHead) st.hlHead.classList.remove('drop-target');
  }
}

function commitBlockMove(ev, origL, origR, target, eventPromise) {
  var dt = unserial(target.ser);
  var hh = Math.floor(target.min / 60), mm = target.min % 60;
  var durMs = Math.max(0, origR - origL);
  var newL = fromWall(dt.y, dt.m, dt.d, hh, mm);
  var newR = newL + durMs;
  var seq = loadSeq;

  var startP = { y: dt.y, m: dt.m, d: dt.d, hh: hh, mm: mm, ths: pad2(hh), tms: pad2(mm) };
  var endP = parts(newR);
  var whenShort = fmtDate(startP) + ' · ' + fmtTime(startP);
  var whenLong = durMs
    ? fmtDate(startP) + ' · ' + fmtTimeLong(startP) + ' – ' + fmtTimeLong(endP)
    : fmtDate(startP) + ' · ' + fmtTimeLong(startP);

  // Optimistic placement so the block settles at once
  ev.l = newL;
  ev.r = newR;
  if (timeRows) renderTimeGrid(timeRows, timeN);

  function revert() {
    ev.l = origL;
    ev.r = origR;
    if (timeRows) {
      for (var i = 0; i < timeRows.length; i++) {
        var r = timeRows[i];
        if (r === ev || (r.id === ev.id && r.cal === ev.cal && r.idx === ev.idx)) {
          r.l = origL;
          r.r = origR;
        }
      }
      if (state.view !== 'month' && state.view !== 'tasks') renderTimeGrid(timeRows, timeN);
    }
  }

  function sendMove(d, scope) {
    var built = buildMovePoke(d, origL, target.ser, target.min, scope, CFG.zone, ev.idx);
    if (!built) {
      revert();
      toast('Could not move "' + ev.name + '"');
      return;
    }
    var savedAt = Date.now();
    poke(built.poke, function(ok) {
      if (!ok) {
        revert();
        toast('The ship did not answer: "' + ev.name + '" was not moved');
        return;
      }
      if (built.undo) {
        toast('Moved "' + ev.name + '" to ' + whenShort, function() {
          revert();
          poke(built.undo, function(uok) {
            if (!uok) toast('The ship did not answer: could not undo move');
            afterChange();
          });
        });
      } else {
        var msg = scope === 'all' ? 'Moved all occurrences of "' + ev.name + '"'
          : scope === 'following' ? 'Moved this and following "' + ev.name + '"'
          : 'Moved this occurrence of "' + ev.name + '" to ' + whenShort;
        toast(msg);
      }
      afterChange();
      setTimeout(function() { sayRefusal(ev.id, savedAt); }, 1500);
    });
  }

  pendingMoves++;
  eventPromise.then(function(d) {
    pendingMoves = Math.max(0, pendingMoves - 1);
    if (!isSeries(d)) {
      sendMove(d, 'all');
      return;
    }
    if (seq !== loadSeq) {
      revert();
      toast('The view reloaded: "' + ev.name + '" was not moved');
      return;
    }
    openMoveModal(ev, origL, target, d, whenLong, function(scope) {
      sendMove(d, scope);
    }, revert);
  }, function(e) {
    pendingMoves = Math.max(0, pendingMoves - 1);
    revert();
    toast('Could not move "' + ev.name + '" (' + ((e && e.message) || 'failed') + ')');
  });
}

function startBlockDrag(e, blk, ev, sliceStartMin, sliceEndMin, sliceOffsetMin, cols, sers, headEls) {
  if (e.button !== 0 || !canDragEvent(ev) || dragState) return;
  clearSelection();
  var blkRect = blk.getBoundingClientRect();
  var blkHeight = Math.max(18, sliceEndMin - sliceStartMin);
  var grabY = Math.max(0, Math.min(blkHeight, e.clientY - blkRect.top));
  var startX = e.clientX, startY = e.clientY;
  var origParts = parts(ev.l);
  var origSer = pserial(origParts);
  var origMin = origParts.hh * 60 + origParts.mm;
  var durMs = Math.max(0, ev.r - ev.l);
  var durMin = Math.round(durMs / 6e4);

  var st = {
    active: false,
    blk: blk,
    grabY: grabY,
    lastX: startX,
    lastY: startY,
    target: null,
    ghost: null,
    ghostTime: null,
    hlCol: null,
    hlHead: null,
    eventPromise: null,
    touchTimer: null,
    scrollTimer: null
  };

  function updatePreview() {
    if (!st.active) return;
    var rects = cols.map(function(col) { return col.getBoundingClientRect(); });
    var ci = colIndexFromX(rects, st.lastX);
    var yPx = st.lastY - rects[ci].top;
    var target = dragTarget(sers, ci, yPx, st.grabY, sliceOffsetMin, DRAG_SNAP);
    st.target = target;

    var col = cols[target.colIdx];
    var head = headEls[target.colIdx];
    if (st.hlCol !== col) {
      if (st.hlCol) st.hlCol.classList.remove('drop-target');
      if (st.hlHead) st.hlHead.classList.remove('drop-target');
      st.hlCol = col;
      st.hlHead = head;
      if (col) col.classList.add('drop-target');
      if (head) head.classList.add('drop-target');
    }
    if (st.ghost.parentNode !== col) col.appendChild(st.ghost);
    st.ghost.style.top = target.sliceMin + 'px';
    var visDur = sliceOffsetMin ? blkHeight : Math.max(20, durMin);
    st.ghost.style.height = Math.max(18, Math.min(1440 - target.sliceMin, visDur)) + 'px';

    var dt = unserial(target.ser);
    var hh = Math.floor(target.min / 60), mm = target.min % 60;
    var sp = { y: dt.y, m: dt.m, d: dt.d, hh: hh, mm: mm, ths: pad2(hh), tms: pad2(mm) };
    if (durMs > 0) {
      var ep = parts(fromWall(dt.y, dt.m, dt.d, hh, mm) + durMs);
      st.ghostTime.textContent = fmtTime(sp) + ' – ' + fmtTime(ep);
    } else {
      st.ghostTime.textContent = fmtTime(sp);
    }
  }

  function activate() {
    if (st.active || dragState !== st) return;
    st.active = true;
    hidePop();
    var tip = document.getElementById('tipbox');
    if (tip) tip.remove();
    // Prefetch full event rule while the user is dragging
    st.eventPromise = getJSON('/event.json?id=' + encodeURIComponent(ev.id) +
      '&cal=' + encodeURIComponent(ev.cal || '') + '&idx=' + (ev.idx || 0));
    st.eventPromise.catch(function() {});
    document.body.classList.add('is-dragging');
    blk.classList.add('dragging-src');
    clearSelection();

    var ghost = document.createElement('div');
    ghost.className = 'blk-ghost';
    ghost.style.background = ev.color || '#4a6a8a';
    ghost.style.color = ink(ev.color || '#4a6a8a');
    var gt = document.createElement('div');
    gt.className = 'blk-time';
    ghost.appendChild(gt);
    ghost.appendChild(document.createTextNode(ev.name));
    st.ghost = ghost;
    st.ghostTime = gt;

    // Auto-scroll the time grid when dragging near top or bottom edge
    if (tgScroll && typeof tgScroll.getBoundingClientRect === 'function') {
      st.scrollTimer = setInterval(function() {
        if (!st.active) return;
        var sr = tgScroll.getBoundingClientRect();
        var edge = 44;
        var delta = 0;
        if (st.lastY < sr.top + edge) delta = -12;
        else if (st.lastY > sr.bottom - edge) delta = 12;
        if (delta) {
          var before = tgScroll.scrollTop;
          tgScroll.scrollTop = before + delta;
          if (tgScroll.scrollTop !== before) updatePreview();
        }
      }, 30);
    }
    updatePreview();
  }

  st.onMove = function(me) {
    st.lastX = me.clientX;
    st.lastY = me.clientY;
    var dx = me.clientX - startX, dy = me.clientY - startY;
    if (!st.active) {
      if (e.pointerType === 'touch') {
        if (dx * dx + dy * dy > 64) cancelDrag();
        return;
      }
      if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return;
      activate();
      return;
    }
    updatePreview();
  };

  st.onUp = function(ue) {
    if (!st.active) {
      cancelDrag();
      return;
    }
    st.lastX = ue.clientX;
    st.lastY = ue.clientY;
    updatePreview();
    var target = st.target;
    var evPromise = st.eventPromise;
    cancelDrag();
    if (!target || (target.ser === origSer && target.min === origMin)) return;
    commitBlockMove(ev, ev.l, ev.r, target, evPromise);
  };

  st.onCancel = function() { cancelDrag(); };
  st.onScroll = function() { updatePreview(); };
  st.onSelectStart = function(se) {
    if (se && se.preventDefault) se.preventDefault();
  };

  dragState = st;
  window.addEventListener('pointermove', st.onMove);
  window.addEventListener('pointerup', st.onUp);
  window.addEventListener('pointercancel', st.onCancel);
  window.addEventListener('blur', st.onCancel);
  if (document.addEventListener) document.addEventListener('selectstart', st.onSelectStart);
  if (tgScroll && tgScroll.addEventListener) tgScroll.addEventListener('scroll', st.onScroll);

  if (e.pointerType === 'touch') {
    st.touchTimer = setTimeout(function() {
      st.touchTimer = null;
      activate();
    }, 220);
  }
}

function gridDays(n) {
  return gridDaysFor(state.y, state.m, state.d, n);
}

function renderTimeGrid(rows, n) {
  cancelDrag();
  timeRows = rows;
  timeN = n;
  var days = gridDays(n);
  var sers = days.map(function(c) { return serial(c.y, c.m, c.d); });
  var today = pserial(parts(Date.now()));

  // header
  tgHead.innerHTML = '';
  var headEls = days.map(function(c) {
    var el = document.createElement('div');
    var ser = serial(c.y, c.m, c.d);
    el.className = 'tg-day' + (ser === today ? ' today' : '') +
      (n === 7 && ser === serial(state.y, state.m, state.d) ? ' axis' : '');
    el.textContent = WDS[(new Date(ser * MS_DAY).getUTCDay() + 6) % 7] + ' ' + c.d;
    el.onclick = function() { state.view = 'day'; state.y = c.y; state.m = c.m; state.d = c.d; load(); };
    if (ser === today) el.setAttribute('aria-current', 'date');
    tgHead.appendChild(pressable(el));
    return el;
  });

  // all-day lane
  tgAllday.innerHTML = '';
  var lanes = days.map(function(c) {
    var el = document.createElement('div');
    el.className = 'ad-col';
    capsOn(serial(c.y, c.m, c.d)).forEach(function(cp) { el.appendChild(capChip(cp)); });
    tgAllday.appendChild(el);
    return el;
  });

  // body: axis + day columns
  tgBody.innerHTML = '';
  var axis = document.createElement('div');
  axis.id = 'tg-axis';
  for (var h = 1; h < 24; h++) {
    var lab = document.createElement('div');
    lab.className = 'hour-label';
    lab.style.top = (h * 60) + 'px';
    lab.textContent = fmtHour(h);
    axis.appendChild(lab);
  }
  tgBody.appendChild(axis);

  var cols = days.map(function(c) {
    var col = document.createElement('div');
    col.className = 'tg-col';
    for (var h = 1; h < 24; h++) {
      var line = document.createElement('div');
      line.className = 'hour-line';
      line.style.top = (h * 60) + 'px';
      col.appendChild(line);
    }
    col.onclick = function(e) {
      if (Date.now() - dragEndedAt < 300) return;
      if (e.target !== col && !e.target.classList.contains('hour-line')) return;
      var rect = col.getBoundingClientRect();
      var min = Math.max(0, Math.min(1410,
        Math.floor((e.clientY - rect.top) / 30) * 30));
      openModal({
        date: c,
        time: pad2(Math.floor(min / 60)) + ':' + pad2(min % 60),
        kind: 'once'
      });
    };
    tgBody.appendChild(col);
    return col;
  });

  // place events
  var perDay = sers.map(function() { return []; });
  rows.forEach(function(ev) {
    // a timed event a day or longer rides in the lane too, its chip
    // showing its start time, not as blocks filling every column
    if (isAllDay(ev) || ev.r - ev.l >= MS_DAY) {
      var s = pserial(evParts(ev, ev.l));
      var e = pserial(evParts(ev, Math.max(ev.l, ev.r - 1)));
      sers.forEach(function(ser, i) {
        if (ser >= s && ser <= e) lanes[i].appendChild(chipEl(ev, ser !== s));
      });
      return;
    }
    var sp = parts(ev.l);
    var rp = parts(ev.r);
    var sSer = pserial(sp);
    var eSer = pserial(parts(Math.max(ev.l, ev.r - 1)));
    var evStartMin = sp.hh * 60 + sp.mm;
    sers.forEach(function(ser, i) {
      if (ser < sSer || ser > eSer) return;
      var sMin = (ser === sSer) ? evStartMin : 0;
      var eMin = (ser === pserial(rp)) ? rp.hh * 60 + rp.mm : 1440;
      if (ev.l === ev.r) eMin = sMin;
      var sliceOffsetMin = (ser - sSer) * 1440 + sMin - evStartMin;
      perDay[i].push({ s: sMin, e: Math.max(eMin, sMin + 20), ev: ev, sliceOffsetMin: sliceOffsetMin });
    });
  });

  perDay.forEach(function(items, i) {
    pack(items);
    items.forEach(function(it) {
      var blk = document.createElement('div');
      blk.className = 'blk';
      blk.style.background = it.ev.color || '#4a6a8a';
      blk.style.color = ink(it.ev.color || '#4a6a8a');
      blk.style.top = it.s + 'px';
      blk.style.height = Math.max(18, it.e - it.s) + 'px';
      var w = 100 / it.ncols;
      blk.style.left = (it.col * w) + '%';
      blk.style.width = 'calc(' + w + '% - 3px)';
      var t = parts(it.ev.l);
      var bt = document.createElement('div'); bt.className = 'blk-time'; bt.textContent = fmtTime(t);
      blk.textContent = ''; blk.appendChild(bt); blk.appendChild(document.createTextNode(it.ev.name));
      blk.title = it.ev.name + (it.ev.note ? ' — ' + it.ev.note : '');
      blk.onclick = function(e) {
        e.stopPropagation();
        if (Date.now() - dragEndedAt < 300) return;
        showPop(it.ev, e.clientX + 6, e.clientY + 6);
      };
      if (canDragEvent(it.ev)) {
        blk.classList.add('draggable');
        blk.addEventListener('pointerdown', function(e) {
          startBlockDrag(e, blk, it.ev, it.s, it.e, it.sliceOffsetMin, cols, sers, headEls);
        });
        // touch-action: pan-y lets a quick swipe on a block scroll vertically,
        // so once a long-press activates a drag we must cancel touchmove
        // (pointermove.preventDefault() cannot stop browser scrolling).
        blk.addEventListener('touchmove', function(e) {
          if (dragState && dragState.blk === blk && dragState.active && e.cancelable) {
            e.preventDefault();
          }
        }, { passive: false });
        blk.addEventListener('contextmenu', function(e) {
          if (dragState && dragState.blk === blk) e.preventDefault();
        });
        blk.addEventListener('dragstart', function(e) {
          e.preventDefault();
        });
      }
      cols[i].appendChild(pressable(blk));
    });
  });

  // now-line
  function placeNow() {
    var np = parts(Date.now());
    var ser = pserial(np);
    var idx = sers.indexOf(ser);
    var old = tgBody.querySelector('.now-line');
    if (old) old.remove();
    if (idx < 0) return;
    var line = document.createElement('div');
    line.className = 'now-line';
    line.style.top = (np.hh * 60 + np.mm) + 'px';
    cols[idx].appendChild(line);
  }
  placeNow();
  if (nowTimer) clearInterval(nowTimer);
  nowTimer = setInterval(placeNow, 60000);

  // the rows above the scroller leave room for its scrollbar, so their
  // columns line up with the ones below
  var gutter = (tgScroll.offsetWidth - tgScroll.clientWidth) + 'px';
  tgHead.style.paddingRight = gutter; tgAllday.style.paddingRight = gutter;

  // scroll to ~8am on first paint only; a save keeps the user's place
  if (!tgScrolled) { tgScroll.scrollTop = 8 * 60 - 20; tgScrolled = true; }
}
var tgScrolled = false;

// ---- view routing -------------------------------------------------

function setLabel() {
  if (state.view === 'tasks') {
    label.textContent = 'Tasks';
  } else if (state.view === 'month') {
    label.textContent = MN[state.m - 1] + ' ' + state.y;
  } else {
    var n = viewDays(state.view);
    if (n > 1) {
      var ds = gridDays(n);
      label.textContent = rangeLabel(ds);
      if (state.view === 'week') {
        var a = ds[0];
        var sub = document.createElement('span');
        sub.className = 'wk-sub';
        sub.textContent = 'Week ' + isoWeek(serial(a.y, a.m, a.d));
        label.appendChild(sub);
      }
    } else {
      var s = serial(state.y, state.m, state.d);
      label.textContent = WDS[(new Date(s * MS_DAY).getUTCDay() + 6) % 7] + ' ' +
        MN[state.m - 1].slice(0, 3) + ' ' + state.d + ', ' + state.y;
    }
  }
}

function syncUrl() {
  var q = '?view=' + state.view + '&date=' +
    state.y + '-' + ('0' + state.m).slice(-2) + '-' + ('0' + state.d).slice(-2);
  history.replaceState(null, '', location.pathname + q);
}

var loader = document.getElementById('loader');
var loaderTimer = null;
var loadSeq = 0;
var shownAt = '';

function load() {
  cancelDrag();
  closeMoveModal(false);
  syncUrl();
  setLabel();
  if (loaderTimer) clearTimeout(loaderTimer);
  loaderTimer = setTimeout(function() { loader.classList.add('on'); }, 150);
  // only the latest load draws: a slow answer for the month just left
  // must not paint over the one now showing. A failed load (null)
  // leaves the grid as it was.
  var seq = ++loadSeq;
  // a popup belongs to the view it was opened on; a refresh keeps it
  var at = state.view + ' ' + state.y + '-' + state.m + '-' + state.d;
  if (at !== shownAt) { hidePop(); shownAt = at; }
  // a tooltip over a chip that is about to be redrawn would stick
  var tip = document.getElementById('tipbox');
  if (tip) tip.remove();
  var settle = function(fn) {
    return function(rows) {
      if (seq !== loadSeq) return;
      clearTimeout(loaderTimer);
      loader.classList.remove('on');
      if (!rows) return;
      document.getElementById('load-err').textContent = '';
      fn(rows);
    };
  };
  VIEWS.forEach(function(v) {
    document.getElementById('v-' + v).classList.toggle('on', state.view === v);
  });
  document.getElementById('month-view').style.display =
    state.view === 'month' ? 'flex' : 'none';
  document.getElementById('time-view').style.display =
    isTimeView(state.view) ? 'flex' : 'none';
  document.getElementById('tasks-view').style.display =
    state.view === 'tasks' ? 'flex' : 'none';
  if (!isTimeView(state.view) && nowTimer) { clearInterval(nowTimer); nowTimer = null; }
  var from, to;
  if (state.view === 'tasks') {
    loadTasks(settle(renderTasks));
  } else if (state.view === 'month') {
    var cs = monthCells();
    from = serial(cs[0].y, cs[0].m, cs[0].d) * MS_DAY - MS_DAY;
    to = serial(cs[41].y, cs[41].m, cs[41].d) * MS_DAY + 2 * MS_DAY;
    fetchWindow(from, to, settle(function(rows) { monthRows = rows; renderMonth(rows); }));
  } else {
    var n = viewDays(state.view);
    var ds = gridDays(n);
    from = serial(ds[0].y, ds[0].m, ds[0].d) * MS_DAY - MS_DAY;
    to = serial(ds[n - 1].y, ds[n - 1].m, ds[n - 1].d) * MS_DAY + 2 * MS_DAY;
    fetchWindow(from, to, settle(function(rows) { renderTimeGrid(rows, n); }));
  }
}

function step(dir) {
  if (state.view === 'tasks') return;
  var c = stepDate(state.view, state.y, state.m, state.d, dir);
  state.y = c.y; state.m = c.m; state.d = c.d;
  load();
}

function goToday() {
  var p = parts(Date.now());
  state.y = p.y; state.m = p.m; state.d = p.d;
  load();
}

document.getElementById('prev').onclick = function() { step(-1); };
document.getElementById('next').onclick = function() { step(1); };
document.getElementById('today').onclick = goToday;
document.getElementById('v-month').onclick = function() { state.view = 'month'; load(); };
document.getElementById('v-week').onclick = function() { state.view = 'week'; load(); };
document.getElementById('v-4day').onclick = function() { state.view = '4day'; load(); };
document.getElementById('v-3day').onclick = function() { state.view = '3day'; load(); };
document.getElementById('v-day').onclick = function() { state.view = 'day'; load(); };
document.getElementById('v-tasks').onclick = function() { state.view = 'tasks'; load(); };

// ---- tasks view ---------------------------------------------------

function loadTasks(cb) {
  // only the tasks: the ship filters, so a big calendar is not sent whole
  Promise.all([getJSON('/events.json?cat=todo' + (state.tag ? '&tag=' + encodeURIComponent(state.tag) : '')), calsReady])
    .then(function(got) {
      var rows = got[0];
      cb((rows || []).filter(function(r) { return r.cat === 'todo'; }).map(function(r) {
        var m = r.meta || {};
        return { id: r.id, cal: r.cal, name: m.name || '', note: m.note || '', tags: m.tags || [],
                 color: safeColor(m.color) || calColor(r.cal) || '', due_ms: r.due_ms || 0, done_ms: r.done_ms || 0, done: !!r.done,
                 priority: r.priority || 0, meta: m, alarms: r.alarms || [], cat: 'todo' };
      }));
    })
    .catch(function(e) { loadFailed(e); cb(null); });
}

function taskRow(t) {
  var row = document.createElement('div');
  row.className = 'task-row' + (t.done ? ' done' : '') + (t.pending ? ' pending' : '');
  var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = t.done;
  cb.disabled = calReadonly(t.cal);
  cb.disabled = cb.disabled || !!t.pending;
  cb.onclick = function(e) {
    e.stopPropagation();
    // it moves at once; the ship is told behind it
    t.done = cb.checked; t.done_ms = cb.checked ? Date.now() : 0;
    renderTasks(lastTasks);
    poke({ action: 'done-event', id: t.id, home: t.cal, done: t.done }, function(ok) {
      if (!ok) toast('The ship did not answer: "' + t.name + '" is unchanged there');
      afterChange();
    });
  };
  var dot = document.createElement('span'); dot.className = 't-dot'; dot.style.background = t.color || '#4a6a8a';
  var nm = document.createElement('span'); nm.className = 't-name'; nm.textContent = t.name; nm.title = t.note || t.name;
  var pr = null;
  if (t.priority) {
    pr = document.createElement('span'); pr.className = 't-pri p' + priBand(t.priority);
    pr.textContent = priBand(t.priority); pr.title = 'Priority ' + t.priority;
  }
  var due = document.createElement('span'); due.className = 't-due';
  if (t.due_ms) {
    due.textContent = fmtDate(dueParts(t.due_ms));
    if (!t.done && pserial(dueParts(t.due_ms)) < pserial(parts(Date.now()))) { due.classList.add('late'); due.textContent += ' · overdue'; }
  }
  var tg = document.createElement('span'); tg.className = 't-tags'; tg.textContent = t.tags.map(function(x) { return '#' + x; }).join(' ');
  row.appendChild(cb); row.appendChild(dot); if (pr) row.appendChild(pr); row.appendChild(nm); row.appendChild(due); row.appendChild(tg);
  row.onclick = function() {
    if (calReadonly(t.cal) || t.pending) return;
    // the row holds everything the task form shows, so the form opens at
    // once, with no round trip to the ship first
    openEdit({ id: t.id, cal: t.cal, cat: 'todo', meta: t.meta || { name: t.name }, due_ms: t.due_ms, done_ms: t.done_ms,
               done: t.done, priority: t.priority, alarms: t.alarms || [] }, { idx: 0, l: t.due_ms || Date.now() });
  };
  return pressable(row);
}

// RFC 5545 PRIORITY bands: 1-4 high, 5 medium, 6-9 low; 0 is none
function priBand(p) { return !p ? '' : p <= 4 ? 'high' : p === 5 ? 'med' : 'low'; }

// the open tasks by when they are due, in the calendar's zone
var TASK_GROUPS = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later', 'Undated'];
function taskGroups(tasks, today) {
  var g = TASK_GROUPS.map(function(n) { return { name: n, rows: [] }; });
  tasks.forEach(function(t) {
    var i = 5;
    if (t.due_ms) { var d = pserial(dueParts(t.due_ms)) - today; i = d < 0 ? 0 : d === 0 ? 1 : d === 1 ? 2 : d < 7 ? 3 : 4; }
    g[i].rows.push(t);
  });
  return g;
}

var DONE_KEEP = 7 * MS_DAY;
var showAllDone = false;
var doneOld = [];
// the list as last drawn: a tick, a save or a quick-add changes it here
// and redraws at once, and the ship's answer replaces it when it comes
var lastTasks = [];
function renderTasks(tasks) {
  lastTasks = tasks;
  var open = document.getElementById('task-open'), done = document.getElementById('task-done');
  open.innerHTML = ''; done.innerHTML = '';
  var byDue = function(a, b) { return (a.due_ms || 9e15) - (b.due_ms || 9e15) || a.name.localeCompare(b.name); };
  var o = tasks.filter(function(t) { return !t.done; }).sort(byDue);
  var d = tasks.filter(function(t) { return t.done; }).sort(function(a, b) { return (b.done_ms || 0) - (a.done_ms || 0) || byDue(a, b); });
  if (!o.length) open.innerHTML = '<div class="task-row" style="border:none;color:#666;cursor:default">Nothing to do.</div>';
  taskGroups(o, pserial(parts(Date.now()))).forEach(function(g) {
    if (!g.rows.length) return;
    var det = document.createElement('details');
    det.className = 'tg'; det.dataset.g = g.name;
    var key = 'cal-tg-' + g.name, closed = false;
    try { closed = localStorage.getItem(key) === '0'; } catch (e) {}
    det.open = !closed;
    det.addEventListener('toggle', function() { try { localStorage.setItem(key, det.open ? '1' : '0'); } catch (e) {} });
    var sum = document.createElement('summary');
    sum.textContent = g.name;
    var n = document.createElement('span'); n.className = 'tg-n'; n.textContent = g.rows.length;
    sum.appendChild(n); det.appendChild(sum);
    // inside a group: highest priority first, none last, then by due and name
    g.rows.sort(function(a, b) { return (a.priority || 10) - (b.priority || 10) || byDue(a, b); })
      .forEach(function(t) { det.appendChild(taskRow(t)); });
    open.appendChild(det);
  });
  // done: the last week by default; older ones on request, or deleted
  var cut = Date.now() - DONE_KEEP;
  // a task done with no date (a file's STATUS:COMPLETED alone) is 0: old
  doneOld = d.filter(function(t) { return typeof t.done_ms === 'number' && t.done_ms < cut; });
  var shown = showAllDone ? d : d.filter(function(t) { return doneOld.indexOf(t) < 0; });
  shown.forEach(function(t) { done.appendChild(taskRow(t)); });
  document.getElementById('task-done-sum').textContent = 'Done (' + d.length + ')';
  document.getElementById('task-done-wrap').style.display = d.length ? '' : 'none';
  document.getElementById('task-done-note').textContent =
    !doneOld.length ? '' : showAllDone ? 'all ' + d.length + ' shown' : doneOld.length + ' older than a week hidden';
  document.getElementById('task-done-all').style.display = doneOld.length ? '' : 'none';
  document.getElementById('task-done-all').textContent = showAllDone ? 'Last week only' : 'Show all';
  document.getElementById('task-done-clear').style.display = doneOld.length ? '' : 'none';
}
document.getElementById('task-done-all').onclick = function() { showAllDone = !showAllDone; load(); };
document.getElementById('task-done-clear').onclick = function() {
  var old = doneOld.filter(function(t) { return !calReadonly(t.cal); });
  if (!old.length) return;
  if (!confirm('Delete ' + old.length + ' done task' + (old.length > 1 ? 's' : '') + ' finished more than a week ago? CalDAV clients and shared calendars lose them too.')) return;
  var btn = this; btn.disabled = true;
  (function next(i) {
    if (i >= old.length) { btn.disabled = false; afterChange(); return; }
    poke({ action: 'del-event', id: old[i].id, home: old[i].cal }, function() { next(i + 1); });
  })(0);
};

// quick-add: the trailing words of what was typed can be #tags and a
// date (today, tomorrow, a weekday, "in 3 days", "next week", "oct 12",
// 2026-10-12); the rest is the name. today is a day serial in the
// calendar's zone. Nothing parsed = the whole text is the name. Words
// that are names or plain words too ("tom", "sun", "sat") are not dates:
// "Call Tom" stays a name, and Saturday is spelled out.
var WDL = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
var NOT_DAYS = ['sun', 'sat'];
var PRI_WORDS = { high: 1, h: 1, med: 5, medium: 5, m: 5, low: 9, l: 9 };
function parseQuickTask(text, today) {
  var words = text.trim().split(/\s+/).filter(Boolean), tags = [], due = null, pri = 0;
  var dow = function(s) { return (s + 3) % 7; };   // serial 0 (1970-01-01) was a Thursday
  var wd = function(w) { return w.length < 3 || NOT_DAYS.indexOf(w) >= 0 ? -1 : WDL.findIndex(function(n) { return n.indexOf(w) === 0; }); };
  var mon = function(w) { return w.length < 3 ? -1 : MN.findIndex(function(n) { return n.toLowerCase().indexOf(w) === 0; }); };
  var monthDay = function(a, b) {
    var m = mon(a), dm = /^(\d{1,2})(st|nd|rd|th)?$/.exec(b);
    if (m < 0 || !dm || +dm[1] < 1 || +dm[1] > 31) return null;
    var y = unserial(today).y, s = serial(y, m + 1, +dm[1]);
    return s < today ? serial(y + 1, m + 1, +dm[1]) : s;
  };
  while (words.length > 1) {
    var w = words[words.length - 1].toLowerCase();
    if (w[0] === '#' && w.length > 1) { tags.unshift(w.slice(1)); words.pop(); continue; }
    if (w[0] === '!' && w.length > 1 && !pri && (/^[1-9]$/.test(w.slice(1)) || PRI_WORDS[w.slice(1)])) {
      pri = PRI_WORDS[w.slice(1)] || +w.slice(1); words.pop(); continue;
    }
    if (due !== null) break;
    var d = null, take = 1, v = words.length > 2 ? words[words.length - 2].toLowerCase() : '';
    if (w === 'today') d = today;
    else if (w === 'tomorrow' || w === 'tmr') d = today + 1;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(w)) { var p = w.split('-'); d = serial(+p[0], +p[1], +p[2]); }
    else if (wd(w) >= 0) d = today + ((wd(w) - dow(today) + 7) % 7 || 7);
    else if (v === 'next' && w === 'week') { d = today + 7; take = 2; }
    else if (words.length > 3 && words[words.length - 3].toLowerCase() === 'in' && /^\d+$/.test(v) && /^(d|day|days|w|wk|week|weeks)$/.test(w)) { d = today + (+v) * (w[0] === 'w' ? 7 : 1); take = 3; }
    else if (v) { d = monthDay(v, w) || monthDay(w, v); if (d !== null) take = 2; }
    if (d === null) break;
    due = d; words.length -= take;
  }
  return { name: words.join(' '), due: due, tags: tags, priority: pri };
}
window.parseQuickTask = parseQuickTask;
var taskName = document.getElementById('task-name');
taskName.addEventListener('input', function() {
  var q = parseQuickTask(taskName.value, pserial(parts(Date.now())));
  var bits = [];
  if (q.due !== null) bits.push('Due ' + fmtDate(unserial(q.due)));
  if (q.priority) bits.push(priBand(q.priority) + ' priority');
  if (q.tags.length) bits.push(q.tags.map(function(t) { return '#' + t; }).join(' '));
  document.getElementById('task-hint').textContent = bits.join(' · ');
});

var taskSave = document.getElementById('task-save');
taskSave.onclick = function() {
  var q = parseQuickTask(document.getElementById('task-name').value, pserial(parts(Date.now())));
  if (!q.name || taskSave.disabled) return;
  var body = { action: 'add-event', cat: 'todo', meta: { name: q.name } };
  var dv = document.getElementById('task-due').value;
  if (q.due !== null) body.due_ms = q.due * MS_DAY;
  else if (dv) { var p = dv.split('-'); body.due_ms = Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  var cs = document.getElementById('task-cal').value;
  if (cs) body.cal = cs;
  var tags = q.tags.slice();
  if (state.tag && tags.indexOf(state.tag) < 0) tags.push(state.tag);
  if (tags.length) body.meta.tags = tags;
  if (q.priority) body.priority = q.priority;
  // the row appears and the box clears at once; the ship is told behind it
  var typed = document.getElementById('task-name').value;
  var mine = { id: '', cal: cs || '', name: q.name, note: '', tags: tags, color: calColor(cs) || '', due_ms: body.due_ms || 0, done_ms: 0,
               done: false, priority: q.priority || 0, meta: body.meta, alarms: [], cat: 'todo', pending: true };
  renderTasks(lastTasks.concat([mine]));
  document.getElementById('task-name').value = ''; document.getElementById('task-hint').textContent = '';
  poke(body, function(ok) {
    if (!ok) {
      renderTasks(lastTasks.filter(function(t) { return t !== mine; }));
      document.getElementById('task-name').value = typed;
      toast('The ship did not answer: "' + q.name + '" was not added');
      return;
    }
    afterChange();
  });
};
document.getElementById('task-name').addEventListener('keydown', function(e) { if (e.key === 'Enter') taskSave.onclick(); });

// Escape closes whatever is open: active drag, move scope, popover, settings, then the form
document.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape') return;
  if (dragState) { cancelDrag(); return; }
  if (moveBack && moveBack.classList.contains('open')) { closeMoveModal(true); return; }
  if (!pop.classList.contains('hidden')) { hidePop(); return; }
  if (settingsBack.classList.contains('open')) closeSettings();
  else if (back.classList.contains('open')) closeModal(true);
});

document.addEventListener('keydown', function(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (dragState || (moveBack && moveBack.classList.contains('open')) ||
      back.classList.contains('open') || settingsBack.classList.contains('open')) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' ||
      e.target.tagName === 'TEXTAREA') return;
  if (state.view === 'tasks') {
    // j/k or the arrows move along the rows, x ticks the one in focus, n goes to the quick-add
    var rows = Array.prototype.slice.call(document.querySelectorAll('#tasks-view .task-row[tabindex]'))
      .filter(function(r) { return r.offsetParent !== null; });
    var at = rows.indexOf(document.activeElement);
    if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); if (rows.length) rows[Math.min(at + 1, rows.length - 1)].focus(); return; }
    if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) rows[Math.max(at - 1, 0)].focus(); return; }
    if (e.key === 'x' && at >= 0) { var cb = rows[at].querySelector('input[type=checkbox]'); if (cb && !cb.disabled) cb.click(); return; }
    if (e.key === 'n') { e.preventDefault(); document.getElementById('task-name').focus(); return; }
  }
  if (e.key === 'm') { state.view = 'month'; load(); }
  if (e.key === 'w') { state.view = 'week'; load(); }
  if (e.key === '4') { state.view = '4day'; load(); }
  if (e.key === '3') { state.view = '3day'; load(); }
  if (e.key === 'd') { state.view = 'day'; load(); }
  if (e.key === 'k') { state.view = 'tasks'; load(); }
  if (e.key === 't') goToday();
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowRight') step(1);
});

// ---- add modal ----------------------------------------------------

var back = document.getElementById('modal-back');
var kindSel = document.getElementById('f-kind');
var dowSel = document.getElementById('f-dow');
var daysDiv = document.getElementById('f-days');
var WDF = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
WD.forEach(function(d, i) {
  var o = document.createElement('option');
  o.value = d; o.textContent = WDF[i];
  dowSel.appendChild(o);
  var t = document.createElement('button');
  t.type = 'button';
  t.className = 'day-tog';
  t.textContent = WDF[i];
  t.dataset.d = d;
  t.setAttribute('aria-pressed', 'false');
  t.onclick = function() { setTog(t, !t.classList.contains('on')); };
  daysDiv.appendChild(t);
});
function setTog(t, on) { t.classList.toggle('on', on); t.setAttribute('aria-pressed', on ? 'true' : 'false'); }
var monSel = document.getElementById('f-month');
var bmonSel = document.getElementById('f-bmonth');
MN.forEach(function(m, i) {
  [monSel, bmonSel].forEach(function(sel) {
    var o = document.createElement('option');
    o.value = i + 1; o.textContent = m;
    sel.appendChild(o);
  });
});

var KIND_HINT = {
  'once': 'Happens a single time.',
  'daily': 'Every day at the chosen time.',
  'weekly': 'Every week on the days you pick.',
  'monthly': 'On that day number each month. Short months are skipped.',
  'monthly-nth': 'On, say, the Second Tuesday of every month.',
  'yearly': 'Once a year on the same date, from the chosen year on.',
  'every': 'A fixed interval on the clock, regardless of timezone.'
};

var cat = 'timed';
var lastEventCat = 'timed';

function syncFields() {
  var k = kindSel.value;
  var rc = (cat === 'timed' || cat === 'allday');   // has a recurrence
  var show = {
    rc: rc,
    bf: cat === 'date',
    df: cat === 'todo',
    tf: cat === 'timed',
    af: cat === 'allday',
    wf: rc && k === 'weekly',
    mf: rc && k === 'monthly',
    nf: rc && k === 'monthly-nth',
    yf: rc && k === 'yearly',
    ef: rc && k === 'every',
    rp: rc && k !== 'once'
  };
  Object.keys(show).forEach(function(c) {
    document.querySelectorAll('.' + c).forEach(function(el) {
      el.style.display = show[c] ? '' : 'none';
    });
  });
  document.getElementById('kind-hint').textContent = KIND_HINT[k] || '';
  document.getElementById('lbl-start').textContent =
    (k === 'once') ? 'Date & time' : 'Starting from';
  syncCallPrompt();
}
kindSel.onchange = syncFields;

var seg = document.getElementById('cat-seg');
var fAllday = document.getElementById('f-allday');
function setCat(c) {
  cat = c;
  if (c === 'timed' || c === 'allday') lastEventCat = c;
  var noun = c === 'todo' ? 'Task' : c === 'date' ? 'Birthday' : 'Event';
  document.getElementById('modal-title').textContent = (editCtx ? 'Edit ' : 'New ') + noun;
  var tab = (c === 'timed' || c === 'allday') ? 'event' : c;
  seg.querySelectorAll('.seg-btn').forEach(function(b) {
    var active = (b.dataset.tab || b.dataset.cat) === tab;
    b.classList.toggle('on', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  if (fAllday) fAllday.checked = (c === 'allday');
  syncFields();
  if (typeof syncTimeUI === 'function') syncTimeUI();
  if (typeof renderCallUI === 'function') renderCallUI();
  renderAlarms();
}
if (fAllday) {
  fAllday.onchange = function() { setCat(fAllday.checked ? 'allday' : 'timed'); };
}

// ---- reminders in the form ------------------------------------------
// fAlarms is the whole list the form holds, in the ship's JSON shape; a
// save sends it entire (absent would keep, [] clears)
var fAlarms = [];
function spanText(s) {
  if (s && s % 86400 === 0) return (s / 86400) + (s === 86400 ? ' day' : ' days');
  if (s && s % 3600 === 0) return (s / 3600) + (s === 3600 ? ' hour' : ' hours');
  if (s % 60 === 0) return (s / 60) + ' min';
  return s + ' s';
}
function alarmText(a, c) {
  if (a.kind === 'before') return a.s ? spanText(a.s) + ' before' : 'At the time';
  if (a.kind === 'at') { var p = parts(a.at_ms); return 'At ' + fmtDate(p) + ', ' + fmtTime(p); }
  if (a.kind === 'offset') {
    if (a.from === 'start' && a.after && c !== 'timed' && a.s % 3600 === 0 && a.s < 86400) return (a.s / 3600) + ':00 the day of';
    return spanText(a.s) + (a.after ? ' after the ' : ' before the ') + (a.from === 'end' ? 'end' : 'start');
  }
  return a.kind;
}
function renderAlarms() {
  var box = document.getElementById('f-alarms');
  var l = fAlarms || [];
  box.innerHTML = '';
  if (!l.length) {
    var e = document.createElement('div'); e.className = 'dav-hint';
    e.textContent = 'None' + (cat === 'timed' ? ' (the ship still sends its heads-up before timed events)' : '');
    box.appendChild(e);
  }
  l.forEach(function(a, i) {
    var row = document.createElement('div'); row.className = 'alarm-row'; row.setAttribute('role', 'listitem');
    var t = document.createElement('span'); t.textContent = alarmText(a, cat) + (a.desc && a.desc !== 'popup' ? ' · ' + a.desc : '');
    var x = document.createElement('button'); x.type = 'button'; x.className = 'nav-btn'; x.textContent = '×';
    x.title = 'Remove'; x.setAttribute('aria-label', 'Remove reminder: ' + alarmText(a, cat));
    x.onclick = function() { fAlarms.splice(i, 1); renderAlarms(); };
    row.appendChild(t); row.appendChild(x); box.appendChild(row);
  });
  var morning = document.querySelector('#f-alarm-add option[value="morning"]');
  if (morning) morning.hidden = cat === 'timed';
}
// a wall clock in the calendar's zone, as a moment
function fromWall(y, m, d, hh, mm) { return fromWallIn(y, m, d, hh, mm, zfmt); }
var alarmSel = document.getElementById('f-alarm-add');
function alarmInputs(mode) {
  document.getElementById('f-alarm-custom').classList.toggle('hidden', mode !== 'custom');
  document.getElementById('f-alarm-when').classList.toggle('hidden', mode !== 'at');
  document.getElementById('f-alarm-go').classList.toggle('hidden', mode !== 'custom' && mode !== 'at');
}
function addAlarm(a) { fAlarms.push(a); renderAlarms(); alarmSel.value = ''; alarmInputs(''); }
alarmSel.onchange = function() {
  var v = alarmSel.value;
  if (!v) { alarmInputs(''); return; }
  if (v === 'custom' || v === 'at') { alarmInputs(v); return; }
  if (v === 'morning') { addAlarm({ kind: 'offset', from: 'start', after: true, s: 9 * 3600, desc: '' }); return; }
  addAlarm({ kind: 'before', s: +v.split(':')[1], desc: '' });
};
document.getElementById('f-alarm-ok').onclick = function() {
  if (alarmSel.value === 'custom') {
    var n = whole('f-alarm-min');
    if (n !== null) addAlarm({ kind: 'before', s: n * 60, desc: '' });
  } else if (alarmSel.value === 'at') {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(document.getElementById('f-alarm-at').value || '');
    if (!m) { document.getElementById('f-status').textContent = 'When: pick a date and time'; return; }
    addAlarm({ kind: 'at', at_ms: fromWall(+m[1], +m[2], +m[3], +m[4], +m[5]), desc: '' });
  }
};
seg.querySelectorAll('.seg-btn').forEach(function(b) {
  b.onclick = function() {
    setCat(b.dataset.tab === 'event' ? lastEventCat : b.dataset.cat);
  };
});

var zoneSel = document.getElementById('f-zone');
var dispSel = document.getElementById('zone-sel');
var configLoaded = false;
var zonesLoaded = false;
var zonesLoading = null;

function fillZoneSelect(sel, zs, withDefault) {
  sel.innerHTML = '';
  if (withDefault) {
    var def = document.createElement('option');
    def.value = '';
    def.textContent = CFG.zone
      ? 'Calendar default (' + CFG.zone + ')'
      : 'Calendar default (UTC)';
    sel.appendChild(def);
  }
  var utc = document.createElement('option');
  utc.value = 'none';
  utc.textContent = 'UTC';
  sel.appendChild(utc);
  zs.forEach(function(z) {
    var o = document.createElement('option');
    o.value = z;
    o.textContent = z;
    sel.appendChild(o);
  });
}

// an event's zone the list lacks (not loaded, or not known here) gets an
// option of its own, so an edit keeps it rather than the calendar's
function keptZoneOption(z, sel) {
  sel = sel || zoneSel;
  var o = sel.querySelector('option[data-kept]');
  if (o) o.remove();
  if (!z || [].some.call(sel.options, function(x) { return x.value === z; })) return;
  o = document.createElement('option');
  o.value = z; o.dataset.kept = '1'; o.textContent = z === 'none' ? 'UTC' : z;
  sel.appendChild(o);
}

// keep the header select showing the configured zone before /zones.json
// arrives (or if missing from the list) so the control is never blank
function syncDispZone() {
  var cur = CFG.zone || 'none';
  keptZoneOption(cur, dispSel);
  dispSel.value = cur;
  syncZoneIndicator();
}

function loadZones() {
  if (zonesLoading) return zonesLoading;
  zonesLoading = getJSON('/zones.json')
    .then(function(zs) {
      zonesLoading = null;
      zonesLoaded = true;
      // an open form keeps its zone (one the list lacks included)
      var was = zoneSel.value;
      fillZoneSelect(zoneSel, zs, true);
      if (was) { keptZoneOption(was); zoneSel.value = was; }
      fillZoneSelect(dispSel, zs, false);
      syncDispZone();
      // a calendar still on UTC offers the browser's zone, once
      if (configLoaded && !CFG.zone && browserZone && browserZone !== 'UTC' && zs.indexOf(browserZone) >= 0) {
        var asked = true;
        try { asked = localStorage.getItem('cal-zone-asked') === '1'; localStorage.setItem('cal-zone-asked', '1'); } catch (e) {}
        if (!asked) toast('Times show in UTC. Use your zone, ' + browserZone + '?', adoptBrowserZone, 'Use it');
      }
    })
    .catch(function() { zonesLoading = null; });
  return zonesLoading;
}

// target: pick the axis date all views orient around
var axisBtn = document.getElementById('axis-btn');
var axisInput = document.getElementById('axis-input');
axisBtn.onclick = function() {
  axisInput.value = state.y + '-' + pad2(state.m) + '-' + pad2(state.d);
  if (axisInput.showPicker) axisInput.showPicker(); else axisInput.click();
};
axisInput.onchange = function() {
  if (!axisInput.value) return;
  var p = axisInput.value.split('-');
  state.y = +p[0]; state.m = +p[1]; state.d = +p[2];
  load();
};

// feeds modal: manage the named external ICS urls

function loadFeeds() {
  getJSON('/feeds.json')
    .then(function(fs) {
      var list = document.getElementById('feeds-list');
      list.innerHTML = '';
      var names = Object.keys(fs);
      if (!names.length) {
        list.innerHTML = '<div class="feed-row empty">No feeds yet. Paste your Google Calendar secret iCal address below.</div>';
        return;
      }
      names.forEach(function(n) {
        var row = document.createElement('div');
        row.className = 'feed-row';
        var nm = document.createElement('span');
        nm.className = 'fn';
        nm.textContent = n;
        var u = document.createElement('span');
        u.className = 'fu';
        u.textContent = fs[n];
        var x = document.createElement('button');
        x.className = 'fx';
        x.textContent = '✕';
        x.title = 'Remove feed';
        x.onclick = function() {
          poke({ action: 'del-feed', name: n }, function() { setTimeout(loadFeeds, 300); });
        };
        row.appendChild(nm); row.appendChild(u); row.appendChild(x);
        list.appendChild(row);
      });
    })
    .catch(function() {});
}

document.getElementById('feed-add').onclick = function() {
  var st = document.getElementById('feeds-status');
  var n = document.getElementById('feed-name').value.trim();
  var u = document.getElementById('feed-url').value.trim();
  if (!n || !u) { st.textContent = 'name and url required'; return; }
  st.textContent = '';
  poke({ action: 'add-feed', name: n, url: u }, function(ok) {
    if (!ok) { st.textContent = 'save failed'; return; }
    document.getElementById('feed-name').value = '';
    document.getElementById('feed-url').value = '';
    setTimeout(loadFeeds, 300);
  });
};

// Google: the user's own OAuth client, connect, link calendars

// Pure setup checks, also exercised by tests/js/google-setup.test.cjs.
var GoogleSetup = (function() {
  function redirect(origin) {
    var u;
    try { u = new URL(origin); } catch (e) { throw new Error('Open Calendar at its public HTTPS address first.'); }
    var local = ['localhost', '127.0.0.1', '[::1]'].indexOf(u.hostname) !== -1;
    if (u.username || u.password || u.origin !== origin || (u.protocol !== 'https:' && !(local && u.protocol === 'http:'))) {
      throw new Error('Open Calendar at its public HTTPS address (HTTP is only for localhost).');
    }
    return origin + '/apps/calendar/google/callback';
  }
  function validate(clientId, secret, saved) {
    if (!/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      throw new Error('Paste the Web application client ID ending in .apps.googleusercontent.com.');
    }
    if (!secret && !(saved && saved.client_id === clientId && saved.client_secret)) {
      throw new Error('Paste this client’s secret too. A saved secret can only be reused with the same client ID.');
    }
  }
  function importClient(text, origin) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('This file is not valid JSON. Choose the JSON saved when the Web client was created, or enter the credentials manually.'); }
    var web = data && data.web;
    if (!web || typeof web !== 'object' || Array.isArray(web)) {
      throw new Error('Choose a Web application OAuth client JSON, not a Desktop client or service account key.');
    }
    if (typeof web.client_id !== 'string' || typeof web.client_secret !== 'string') {
      throw new Error('The client JSON must contain a client ID and secret.');
    }
    var id = web.client_id.trim(), secret = web.client_secret.trim();
    validate(id, secret, null);
    var uri = redirect(origin);
    if (!Array.isArray(web.redirect_uris) || web.redirect_uris.indexOf(uri) === -1) {
      throw new Error('This JSON does not list the exact redirect URI shown above. Update this client in Google Cloud, then enter its matching credentials manually or keep the secret already saved for this client.');
    }
    // Never import auth_uri/token_uri or other endpoints from a file.
    return { client_id: id, client_secret: secret };
  }
  function httpHelp(status) {
    if (status === 401) return 'Sign into your ship again, then reconnect Google if needed.';
    if (status === 403) return 'Check the ship login and permits, Google Calendar API, and Workspace app policy.';
    if (status === 429) return 'Google or the ship is rate limiting requests. Try again later.';
    return 'Check the connection and try again. No success has been confirmed.';
  }
  return { redirect: redirect, validate: validate, importClient: importClient, httpHelp: httpHelp };
})();
// End pure setup checks.

var googleSettings = null;
function googleResponse(r) {
  if (!r.ok) throw new Error('HTTP ' + r.status + '. ' + GoogleSetup.httpHelp(r.status));
  return r;
}
function googleBody() {
  if (!googleSettings) throw new Error('Google settings have not loaded. Reopen Settings before saving.');
  GoogleSetup.redirect(location.origin);
  var cid = document.getElementById('google-cid').value.trim();
  var sec = document.getElementById('google-csec').value.trim();
  GoogleSetup.validate(cid, sec, googleSettings);
  return { client_id: cid, client_secret: sec, origin: location.origin };
}

function loadGoogle() {
  var st = document.getElementById('google-status');
  getJSON('/google.json')
    .then(function(g) {
      googleSettings = g;
      document.getElementById('google-cid').value = g.client_id || '';
      document.getElementById('google-csec').value = '';
      document.getElementById('google-csec').placeholder = g.client_secret ? g.client_secret + ' (saved)' : 'GOCSPX-…';
      var linked = g.linked || {};
      var n = Object.keys(linked).length;
      st.textContent = g.connected ? (n ? 'Google authorization saved. ' + n + ' calendar' + (n === 1 ? '' : 's') + ' linked; check each last sync below.' : 'Google authorization saved. Link a calendar below to start syncing.') : (g.client_id ? 'Client saved. Connect to Google, then link your calendars.' : 'Start with the setup steps below.');
      document.getElementById('google-connect').textContent = g.connected ? 'Reconnect Google' : 'Save and connect';
      document.getElementById('google-disconnect').disabled = !g.connected;
      document.getElementById('google-setup').open = !g.client_id;
      if (g.connected) loadGoogleCalendars(linked);
      else document.getElementById('google-list').innerHTML = '';
      syncCallPrompt();
    })
    .catch(function() { googleSettings = null; st.textContent = 'Could not read Google settings. Check your ship login and Calendar permits, then reopen Settings.'; syncCallPrompt(); });
}

var googleStatusPending = null;
function loadGoogleStatus() {
  if (googleStatusPending) return googleStatusPending;
  googleStatusPending = getJSON('/google.json')
    .then(function(g) { googleSettings = g; syncCallPrompt(); })
    .catch(function() {})
    .then(function() { googleStatusPending = null; });
  return googleStatusPending;
}

// the conflict log (every backend writes it): what the other side won
// over, each local copy downloadable, and a way to clear it
var conflictUrls = [];
function loadConflicts() {
  getJSON('/google/conflicts.json').then(function(cs) {
    // the last list's downloads go with it
    conflictUrls.forEach(function(u) { URL.revokeObjectURL(u); });
    conflictUrls = [];
    var gl = document.getElementById('google-conflicts');
    gl.textContent = cs.length ? (cs.length + ' conflict' + (cs.length === 1 ? '' : 's') + ' logged') : '';
    gl.onclick = function(e) { e.preventDefault(); var sect = document.getElementById('conflicts-sect'); sect.open = true; sect.scrollIntoView(); };
    var list = document.getElementById('conflicts-list');
    list.innerHTML = '';
    if (!cs.length) { list.innerHTML = '<div class="feed-row empty">No conflicts.</div>'; return; }
    cs.slice().reverse().forEach(function(c) {
      var row = document.createElement('div'); row.className = 'feed-row';
      var nm = document.createElement('span'); nm.className = 'fn';
      nm.textContent = (CALS[c.cal] ? CALS[c.cal].name : c.cal) + ': ' + c.why;
      var u = document.createElement('span'); u.className = 'fu';
      u.textContent = stamp(c.at_ms) + ' · ' + c.uid;
      row.appendChild(nm); row.appendChild(u);
      if (c.local) {
        var a = document.createElement('a'); a.className = 'fx'; a.style.fontSize = '12px';
        a.textContent = 'Your copy';
        a.href = URL.createObjectURL(new Blob([c.local], { type: 'text/calendar' }));
        conflictUrls.push(a.href);
        a.download = 'conflict.ics';
        row.appendChild(a);
      }
      list.appendChild(row);
    });
  }).catch(function() {});
}
document.getElementById('conflicts-clear').onclick = function() {
  if (!confirm('Clear the conflict log? The kept local copies go with it.')) return;
  busy(this, postJSON('/google/conflicts/clear')).then(loadConflicts);
};

// import: an .ics file into a calendar, each object replacing one with
// its UID
document.getElementById('imp-go').onclick = function() {
  var st = document.getElementById('imp-status');
  var f = document.getElementById('imp-file').files[0];
  var cal = document.getElementById('imp-cal').value;
  if (!f) { st.textContent = 'pick a file'; return; }
  st.textContent = 'importing…';
  var btn = this;
  busy(btn, f.text().then(function(body) {
    return fetch(CAL + '/import?cal=' + encodeURIComponent(cal), { method: 'POST', headers: { 'content-type': 'text/calendar' }, body: body });
  }).then(function(r) { if (!r.ok) return r.text().then(function(t) { throw new Error(t || r.status); }); return r.json(); })
    .then(function(d) {
      st.textContent = d.imported + ' imported' + (d.skipped ? ', ' + d.skipped + ' could not be read' : '');
      document.getElementById('imp-file').value = '';
      loadCalsList(); refresh();
    })
    .catch(function(e) { st.textContent = 'import failed: ' + e.message; }));
};

function loadGoogleCalendars(linked) {
  var list = document.getElementById('google-list');
  list.innerHTML = '<div class="feed-row empty">Loading…</div>';
  getJSON('/google/calendars.json')
    .then(function(cs) {
      list.innerHTML = '';
      cs.forEach(function(c) {
        var row = document.createElement('div');
        row.className = 'feed-row';
        var dot = document.createElement('span');
        dot.style.cssText = 'width:10px;height:10px;border-radius:50%;display:inline-block;background:' + (safeColor(c.color) || '#888');
        var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = c.name + (c.primary ? ' (primary)' : '');
        var u = document.createElement('span'); u.className = 'fu';
        var linkedId = c.linked;
        u.textContent = linkedId ? ('linked' + (linked[linkedId] && linked[linkedId].last_ms ? ', synced ' + stamp(linked[linkedId].last_ms) : ', not synced yet')) : '';
        if (linkedId && linked[linkedId] && linked[linkedId].error) {
          u.textContent += ' · ' + linked[linkedId].error;
          u.classList.add('err');
        }
        var b = document.createElement('button'); b.className = 'fx'; b.style.fontSize = '12px';
        b.textContent = linkedId ? 'Unlink' : 'Link';
        b.onclick = function() {
          // unlinking deletes the ship's copy, tasks and unpushed edits
          // with it; Make local is the way to keep them
          if (linkedId && !confirm('Unlink "' + c.name + '"? Its copy on this ship is deleted, including tasks, which Google does not keep. Use Make local under Calendars to keep them.')) return;
          var body = linkedId ? { id: linkedId } : { google_id: c.id, name: c.name, color: safeColor(c.color) };
          busy(b, postJSON('/google/' + (linkedId ? 'unlink' : 'link'), body)
            .then(googleResponse)
            .then(function() { loadGoogle(); loadCals(); })
            .catch(function(e) { document.getElementById('google-msg').textContent = 'Could not ' + (linkedId ? 'unlink' : 'link') + ': ' + e.message; }));
        };
        row.appendChild(dot); row.appendChild(nm); row.appendChild(u); row.appendChild(b);
        list.appendChild(row);
      });
      if (!cs.length) list.innerHTML = '<div class="feed-row empty">No calendars on this account.</div>';
    })
    .catch(function(e) {
      list.innerHTML = '<div class="feed-row empty err"></div>';
      list.firstChild.textContent = 'Could not list calendars (' + e.message + '). First check Google Calendar API is enabled in the same project as your client, then use Refresh calendar list. Keep your existing client. If it still fails, check account permissions, Workspace policy, and authorization expiry.';
    });
}

document.getElementById('google-save').onclick = function() {
  // the origin goes along: the ship behind a TLS proxy sees http, and the
  // redirect URI Google is told must be the one shown here and registered
  var msg = document.getElementById('google-msg'), body;
  try { body = googleBody(); } catch (e) { msg.textContent = e.message; return; }
  busy(this, postJSON('/google/config', body))
    .then(googleResponse)
    .then(function() { msg.textContent = 'Client saved. Connect to Google, then link calendars.'; loadGoogle(); })
    .catch(function(e) { msg.textContent = 'Could not save: ' + e.message; });
};
// connect saves a client id typed and not saved yet, so the consent
// screen is asked for the client on the page
document.getElementById('google-connect').onclick = function() {
  var msg = document.getElementById('google-msg');
  var body;
  try { body = googleBody(); } catch (e) { msg.textContent = e.message; return; }
  if (googleSettings.connected && !confirm('Reconnect Google? This replaces the authorization for every linked Google calendar. Choose the same account to keep its calendars syncing. This does not add a second account.')) return;
  busy(this, postJSON('/google/config', body)
    .then(googleResponse)
    .then(function() { document.getElementById('google-csec').value = ''; location.href = CAL + '/google/connect'; })
    .catch(function(e) { msg.textContent = 'Could not save the client: ' + e.message; }));
};
document.getElementById('google-disconnect').onclick = function() {
  if (!confirm('Disconnect Google? All linked Google calendars will stop syncing. This forgets the ship’s tokens; revoke the app in your Google account too if you want to withdraw its grant.')) return;
  busy(this, postJSON('/google/disconnect').then(googleResponse).then(function() { loadGoogle(); })
    .catch(function(e) { document.getElementById('google-msg').textContent = 'Could not disconnect: ' + e.message; }));
};
document.getElementById('google-refresh').onclick = function() {
  if (googleSettings && googleSettings.connected) loadGoogleCalendars(googleSettings.linked || {});
  else document.getElementById('google-msg').textContent = 'Connect to Google before refreshing its calendar list.';
};
document.getElementById('google-sync-now').onclick = function() {
  busy(this, postJSON('/google/sync').then(googleResponse).then(function() {
    document.getElementById('google-msg').textContent = 'Sync requested. Check each calendar’s last sync time and any error below.';
    setTimeout(function() { loadGoogle(); refresh(); }, 3000);
  }).catch(function(e) { document.getElementById('google-msg').textContent = 'Could not request sync: ' + e.message; }));
};
document.getElementById('google-client-file').onchange = function() {
  var input = this, f = input.files[0], msg = document.getElementById('google-msg');
  if (!f) return;
  if (f.size > 65536) { msg.textContent = 'Choose the small OAuth client JSON file (at most 64 KB).'; input.value = ''; return; }
  f.text().then(function(text) {
    var client = GoogleSetup.importClient(text, location.origin);
    document.getElementById('google-cid').value = client.client_id;
    document.getElementById('google-csec').value = client.client_secret;
    msg.textContent = 'Client imported locally. Press Save and connect to send it to your ship.';
  }).catch(function(e) { msg.textContent = e.message; }).finally(function() { input.value = ''; });
};
document.getElementById('google-copy-redirect').onclick = function() {
  var msg = document.getElementById('google-msg');
  Promise.resolve().then(function() { return navigator.clipboard.writeText(GoogleSetup.redirect(location.origin)); })
    .then(function() { msg.textContent = 'Redirect URI copied. Paste it under Authorized redirect URIs in Google Cloud.'; })
    .catch(function() { msg.textContent = 'Clipboard unavailable. Select and copy the redirect URI shown above.'; });
};
function openGoogleSettings() {
  openSettings();
  var sect = document.getElementById('google-sect');
  sect.open = true;
  var setup = document.getElementById('google-setup');
  if (setup && !(googleSettings && googleSettings.client_id)) setup.open = true;
  sect.scrollIntoView();
}
if (new URLSearchParams(location.search).get('google') === 'connected' || location.hash === '#google') { setTimeout(openGoogleSettings, 500); }
window.addEventListener('hashchange', function() { if (location.hash === '#google') openGoogleSettings(); });

// the settings screen: calendars, sharing, following, Google, feeds
var settingsBack = document.getElementById('settings-back');
function openSettings() {
  document.getElementById('dav-url').textContent = location.origin + CAL + '/dav/';
  document.getElementById('dav-new').classList.add('hidden');
  document.getElementById('google-redirect').textContent = location.origin + CAL + '/google/callback';
  loadCalsList(); loadShares(); loadInvites(); loadDav(); loadCdav(); loadGoogle(); loadFeeds(); loadConflicts(); loadOutcomes();
  if (!settingsBack.classList.contains('open')) settingsOpener = document.activeElement;
  settingsBack.classList.add('open');
  document.getElementById('settings-close').focus();
}
var settingsOpener = null;
trapTab(document.getElementById('settings-modal'));
// after a save: had the ship refused it, say why. The record's times are
// the ship's clock, so a minute's slack, and a refusal is said once.
var saidRefusalAt = 0;
function sayRefusal(id, since) {
  getJSON('/outcomes.json').then(function(o) {
    var r = (o.refusals || []).filter(function(x) {
      return x.at_ms > saidRefusalAt && x.at_ms >= since - 60000 && x.id === id;
    }).pop();
    if (!r) return;
    saidRefusalAt = r.at_ms;
    toast('Not saved: ' + r.why);
    refresh();
  }).catch(function() {});
}

// the faults that stand, with what clears each, and the last changes the
// ship refused, with why (docs/logging.md): the record the console's one
// line points at
function loadOutcomes() {
  getJSON('/outcomes.json').then(function(o) {
    var fl = document.getElementById('faults-list'), rl = document.getElementById('refusals-list');
    var when = function(ms) { return ms ? stamp(ms) : ''; };
    var line = function(box, text, cls) {
      var row = document.createElement('div'); row.className = cls || 'alarm-row';
      var t = document.createElement('span'); t.textContent = text; row.appendChild(t); box.appendChild(row);
    };
    fl.innerHTML = ''; rl.innerHTML = '';
    var faults = o.faults || {}, keys = Object.keys(faults).sort();
    if (!keys.length) line(fl, 'No faults.', 'dav-hint');
    keys.forEach(function(k) {
      var f = faults[k];
      line(fl, f.what + '. To clear it: ' + f.remedy + '.' + (f.since_ms ? ' Since ' + when(f.since_ms) + (f.count > 1 ? ', seen ' + f.count + ' times' : '') + '.' : ''));
    });
    var rs = (o.refusals || []).slice().reverse();
    if (!rs.length) line(rl, 'None.', 'dav-hint');
    rs.forEach(function(r) {
      line(rl, r.action + (r.from ? ' from ' + r.from : '') + ': ' + r.why + (r.at_ms ? ' (' + when(r.at_ms) + ')' : ''));
    });
    document.getElementById('faults-sect').open = keys.length > 0;
  }).catch(function() {});
}
function closeSettings() {
  // a field still focused has not fired its change yet
  var inside = document.activeElement && settingsBack.contains(document.activeElement);
  if (inside) document.activeElement.blur();
  settingsBack.classList.remove('open'); loadCals(); refresh();
  if (inside && settingsOpener && document.contains(settingsOpener)) {
    if (settingsOpener.offsetParent !== null) settingsOpener.focus();
    else if (back.classList.contains('open') && fCall) fCall.focus();
  }
}
document.getElementById('settings-btn').onclick = openSettings;
document.getElementById('settings-close').onclick = closeSettings;
backdropClose(settingsBack, closeSettings);

// a click on the backdrop closes a modal, but not the end of a drag
// that started inside it (a text selection, say)
function backdropClose(el, close) {
  var down = null;
  el.addEventListener('mousedown', function(e) { down = e.target; });
  el.addEventListener('click', function(e) { if (e.target === el && down === el) close(); });
}

function loadCalsList() {
  getJSON('/calendars.json').then(function(cs) {
    var list = document.getElementById('cals-list');
    list.innerHTML = '';
    cs.forEach(function(c) {
      var row = document.createElement('div'); row.className = 'feed-row cal-row';
      var color = document.createElement('input'); color.type = 'color'; color.value = c.color || '#101541';
      color.setAttribute('aria-label', 'Color of ' + c.name);
      var nm = document.createElement('input'); nm.value = c.name; nm.style.flex = '1';
      nm.setAttribute('aria-label', 'Name of ' + c.name);
      var badge = document.createElement('span'); badge.className = 'kind-badge';
      badge.textContent = c.kind === 'google' ? 'google' : c.kind === 'caldav' ? 'followed' : c.kind === 'ship' ? 'shared with you' : 'local';
      var n = document.createElement('span'); n.className = 'fu'; n.style.flex = '0 0 auto'; n.textContent = c.count + (c.count === 1 ? ' event' : ' events');
      // a name or color saves when it is changed (on Enter, leaving the
      // field, or closing the picker), so closing Settings loses nothing
      var saveRow = function() {
        if (!nm.value.trim()) { nm.value = c.name; return; }
        poke({ action: 'edit-calendar', id: c.id, name: nm.value.trim(), color: color.value }, function() { loadCals(); });
      };
      nm.onchange = saveRow; color.onchange = saveRow;
      var del = document.createElement('button'); del.className = 'fx'; del.textContent = '✕'; del.title = 'Delete this calendar and its events';
      if (c.id === 'default' || c.kind !== 'local') del.style.visibility = 'hidden';
      var sh = document.createElement('button'); sh.className = 'fx'; sh.style.fontSize = '12px'; sh.textContent = 'Share…'; sh.title = 'Share this calendar with another ship';
      if (c.kind === 'ship') sh.style.display = 'none';
      sh.onclick = function() {
        var ship = prompt('Share "' + c.name + '" with which ship? (e.g. ~sampel-palnet)');
        if (!ship) return;
        ship = ship.trim(); if (ship[0] !== '~') ship = '~' + ship;
        // Cancel here backs out; it does not mean "read only"
        var mode = prompt('May ' + ship + ' edit it, or only read it? Type edit or read.', 'read');
        if (mode === null) return;
        mode = mode.trim().toLowerCase();
        if (mode !== 'edit' && mode !== 'read') { alert('Type edit or read. Nothing was shared.'); return; }
        var edit = mode === 'edit';
        if (c.kind !== 'local') {
          var src = c.kind === 'google' ? 'Google' : 'its source';
          if (!confirm('"' + c.name + '" syncs with ' + src + '. ' + (edit ? ship + "'s edits will reach " + src + ' through this ship, as if you made them. ' : '') + 'A sync hiccup on either side could show ' + ship + ' a stale copy for a while. Share anyway?')) return;
        }
        postJSON('/share/share', { id: c.id, ship: ship, mode: mode })
          .then(function(r) { if (!r.ok) return r.text().then(function(t) { throw new Error(t); }); return r.json(); })
          .then(function(d) { loadShares(); if (!d.notified) alert(ship + ' could not be reached right now (down, or it has no calendar app yet). The share is recorded here; share again once it is up to send the offer.'); })
          .catch(function(e) { alert('could not share: ' + e.message); });
      };
      var mig = document.createElement('button'); mig.className = 'fx'; mig.style.fontSize = '12px'; mig.textContent = 'Make local'; mig.title = 'Copy everything once and stop syncing; the source is left as it is';
      if (c.kind === 'local') mig.style.display = 'none';
      mig.onclick = function() {
        if (!confirm('Make "' + c.name + '" a local calendar? It pulls once more, then stops syncing and keeps its ' + c.count + ' events here. The ' + (c.kind === 'google' ? 'Google' : 'source') + ' calendar is not changed; delete it there yourself if you no longer want it.')) return;
        mig.textContent = 'working…';
        postJSON('/migrate', { id: c.id })
          .then(function(r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function() { loadCalsList(); loadCdav(); loadGoogle(); })
          .catch(function() { mig.textContent = 'failed'; });
      };
      del.onclick = function() { if (!confirm('Delete "' + c.name + '" and its ' + c.count + ' events?')) return; poke({ action: 'del-calendar', id: c.id }, function() { setTimeout(loadCalsList, 300); }); };
      row.appendChild(color); row.appendChild(nm); row.appendChild(badge); row.appendChild(n); row.appendChild(sh); row.appendChild(mig); row.appendChild(del);
      list.appendChild(row);
    });
  }).catch(function() {});
}
document.getElementById('cal-new-add').onclick = function() {
  var st = document.getElementById('cals-status');
  var name = document.getElementById('cal-new-name').value.trim();
  if (!name) { st.textContent = 'name required'; return; }
  st.textContent = '';
  var base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('cal-' + Date.now());
  // the ship refuses an id it has, silently; pick a free one here
  var id = base;
  for (var n = 2; CALS[id]; n++) id = base + '-' + n;
  var btn = this;
  btn.disabled = true;
  poke({ action: 'add-calendar', id: id, name: name, color: document.getElementById('cal-new-color').value }, function(ok) {
    btn.disabled = false;
    if (!ok) { st.textContent = 'could not add'; return; }
    document.getElementById('cal-new-name').value = '';
    setTimeout(loadCalsList, 300);
  });
};

// sharing with ships: what we share, and what was shared with us
function loadShares() {
  getJSON('/share/shares.json').then(function(d) {
    var list = document.getElementById('shares-list');
    list.innerHTML = '';
    var shares = d.shares || {}, any = false;
    Object.keys(shares).forEach(function(cid) {
      Object.keys(shares[cid]).forEach(function(ship) {
        any = true;
        var row = document.createElement('div'); row.className = 'feed-row';
        var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = (CALS[cid] ? CALS[cid].name : cid);
        var u = document.createElement('span'); u.className = 'fu'; u.textContent = ship + ' · ' + (shares[cid][ship] === 'edit' ? 'can edit' : 'read only');
        var x = document.createElement('button'); x.className = 'fx'; x.textContent = 'Revoke'; x.style.fontSize = '12px';
        x.onclick = function() {
          if (!confirm('Stop sharing "' + nm.textContent + '" with ' + ship + '? Their copy stays with them as a calendar of their own; it just stops syncing.')) return;
          postJSON('/share/revoke', { id: cid, ship: ship }).then(loadShares);
        };
        row.appendChild(nm); row.appendChild(u); row.appendChild(x); list.appendChild(row);
      });
    });
    if (!any) list.innerHTML = '<div class="feed-row empty">Nothing shared yet. Use Share… on a calendar above.</div>';
    var ol = document.getElementById('offers-list');
    ol.innerHTML = '';
    var offers = d.offers || {}, accepted = d.accepted || {}, anyO = false;
    Object.keys(offers).forEach(function(key) {
      anyO = true; var o = offers[key];
      var row = document.createElement('div'); row.className = 'feed-row';
      var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = (o.name || o.cal) + ' from ' + o.host;
      var u = document.createElement('span'); u.className = 'fu'; u.textContent = o.mode === 'edit' ? 'read and edit' : 'read only';
      var a = document.createElement('button'); a.className = 'fx'; a.style.fontSize = '12px'; a.textContent = 'Accept';
      a.onclick = function() { postJSON('/share/accept', { key: key }).then(function() { setTimeout(function() { loadShares(); loadCalsList(); loadCals(); }, 1500); }); };
      var dcl = document.createElement('button'); dcl.className = 'fx'; dcl.textContent = '✕'; dcl.title = 'Decline';
      dcl.onclick = function() { postJSON('/share/decline', { key: key }).then(loadShares); };
      row.appendChild(nm); row.appendChild(u); row.appendChild(a); row.appendChild(dcl); ol.appendChild(row);
    });
    Object.keys(accepted).forEach(function(id) {
      anyO = true; var r = accepted[id];
      var row = document.createElement('div'); row.className = 'feed-row';
      var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = (CALS[id] ? CALS[id].name : id) + ' (' + r.key.split('/')[0] + ')';
      var u = document.createElement('span'); u.className = 'fu'; u.textContent = r.error ? r.error : ((r.mode === 'edit' ? 'read and edit' : 'read only') + (r.last_ms ? ', synced ' + stamp(r.last_ms) : ', not synced yet'));
      if (r.error) u.style.color = '#f87171';
      row.appendChild(nm); row.appendChild(u); ol.appendChild(row);
    });
    if (!anyO) ol.innerHTML = '<div class="feed-row empty">No calendar has been shared with you.</div>';
  }).catch(function() {});
}

// invitations from other ships: answer each, picking the calendar for it
function loadInvites() {
  getJSON('/invites.json').then(function(rows) {
    var list = document.getElementById('invites-list');
    var btn = document.getElementById('invites-btn');
    var pending = rows.filter(function(r) { return !r.status; }).length;
    btn.textContent = pending + (pending === 1 ? ' invitation' : ' invitations');
    btn.classList.toggle('hidden', !pending);
    list.innerHTML = '';
    if (!rows.length) { list.innerHTML = '<div class="feed-row empty">No invitations.</div>'; return; }
    rows.sort(function(a, b) { return (a.start_ms || 0) - (b.start_ms || 0); }).forEach(function(r) {
      var row = document.createElement('div'); row.className = 'feed-row';
      var nm = document.createElement('span'); nm.className = 'fn';
      nm.textContent = (r.name || r.uid) + ' from ' + r.host + (r.start_ms ? ', ' + fmtDate(msToUTC(r.start_ms)) : '');
      var u = document.createElement('span'); u.className = 'fu';
      u.textContent = (r.status ? GUEST_ST[r.status] : 'no answer yet') + (r.status && r.told === false ? ', the host has not heard yet' : '');
      var sel = document.createElement('select'); sel.setAttribute('aria-label', 'Calendar for ' + (r.name || r.uid));
      // not a calendar another ship shares with us: the ship takes no
      // invitation onto one
      Object.keys(CALS).filter(function(id) { return !calReadonly(id) && CALS[id].kind !== 'ship'; }).forEach(function(id) {
        var o = document.createElement('option'); o.value = id; o.textContent = CALS[id].name; sel.appendChild(o);
      });
      sel.value = r.cal || r.route || 'default';
      if (sel.selectedIndex < 0) sel.value = 'default';
      row.appendChild(nm); row.appendChild(u); row.appendChild(sel);
      [['accepted', 'Going'], ['tentative', 'Maybe'], ['declined', 'No']].forEach(function(a) {
        var b = document.createElement('button'); b.className = 'fx'; b.style.fontSize = '12px'; b.textContent = a[1];
        if (r.status === a[0]) b.style.color = '#eee';
        b.onclick = function() {
          busy(b, answerInvite({ key: r.key, status: a[0], cal: sel.value }))
            .then(function() { loadInvites(); afterChange(); }, function() {});
        };
        row.appendChild(b);
      });
      list.appendChild(row);
    });
  }).catch(function() {});
}
document.getElementById('invites-btn').onclick = function() {
  openSettings(); document.getElementById('invites-sect').open = true; document.getElementById('invites-sect').scrollIntoView();
};

// following: a remote CalDAV calendar
function loadCdav() {
  getJSON('/caldav/subscriptions.json').then(function(subs) {
    var list = document.getElementById('cdav-list');
    list.innerHTML = '';
    if (!subs.length) { list.innerHTML = '<div class="feed-row empty">Not following any calendar.</div>'; return; }
    subs.forEach(function(sub) {
      var row = document.createElement('div'); row.className = 'feed-row';
      var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = sub.user + ' @ ' + sub.url;
      var u = document.createElement('span'); u.className = 'fu'; u.textContent = sub.error ? sub.error : (sub.last_ms ? 'synced ' + stamp(sub.last_ms) : 'not synced yet');
      if (sub.error) u.style.color = '#f87171';
      var x = document.createElement('button'); x.className = 'fx'; x.textContent = 'Unfollow'; x.style.fontSize = '12px';
      x.onclick = function() {
        // unfollowing deletes the ship's copy; Make local keeps it
        if (!confirm('Unfollow ' + sub.url + '? Its copy on this ship is deleted, with any edits not yet sent. Use Make local under Calendars to keep it.')) return;
        postJSON('/caldav/unsubscribe', { id: sub.id })
          .then(function() { loadCdav(); loadCalsList(); });
      };
      row.appendChild(nm); row.appendChild(u); row.appendChild(x);
      list.appendChild(row);
    });
  }).catch(function() {});
}
document.getElementById('cdav-add').onclick = function() {
  var st = document.getElementById('cdav-status');
  var body = { url: document.getElementById('cdav-url').value.trim(), user: document.getElementById('cdav-user').value.trim(), password: document.getElementById('cdav-pass').value, name: document.getElementById('cdav-name').value.trim(), color: document.getElementById('cdav-color').value };
  if (!body.url) { st.textContent = 'url required'; return; }
  st.textContent = 'following…';
  busy(this, postJSON('/caldav/subscribe', body))
    .then(function(r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function() { st.textContent = ''; document.getElementById('cdav-url').value = ''; document.getElementById('cdav-pass').value = ''; setTimeout(function() { loadCdav(); loadCalsList(); }, 2000); })
    .catch(function(e) { st.textContent = 'could not follow (' + e.message + ')'; });
};
document.getElementById('cdav-sync').onclick = function() {
  postJSON('/caldav/sync').then(function() { setTimeout(loadCdav, 3000); });
};

// tags: the filter in the header, from tags.json
var tagFilter = document.getElementById('tag-filter');
function loadTags() {
  getJSON('/tags.json').then(function(ts) {
    var cur = tagFilter.value;
    tagFilter.innerHTML = '';
    var all = document.createElement('option'); all.value = ''; all.textContent = 'All tags'; tagFilter.appendChild(all);
    ts.forEach(function(t) {
      var o = document.createElement('option'); o.value = t.tag; o.textContent = t.tag + ' (' + t.count + ')'; tagFilter.appendChild(o);
    });
    tagFilter.value = cur;
    tagFilter.style.display = ts.length ? '' : 'none';
    // the filtered tag is gone: stop filtering by it
    if (state.tag && tagFilter.value !== state.tag) { state.tag = ''; load(); }
  }).catch(function() {});
}
tagFilter.onchange = function() { state.tag = tagFilter.value; load(); };
function parseTags(text) {
  return text.split(',').map(function(t) { return t.trim(); }).filter(function(t, i, a) { return t && a.indexOf(t) === i; });
}

// CalDAV clients: list, mint (the password shows once), revoke

function loadDav() {
  getJSON('/dav-clients.json')
    .then(function(cs) {
      var list = document.getElementById('dav-list');
      list.innerHTML = '';
      if (!cs.length) {
        list.innerHTML = '<div class="feed-row empty">No clients yet.</div>';
        return;
      }
      cs.forEach(function(c) {
        var row = document.createElement('div');
        row.className = 'feed-row';
        var nm = document.createElement('span');
        nm.className = 'fn';
        nm.textContent = c.name;
        var u = document.createElement('span');
        u.className = 'fu';
        u.textContent = 'since ' + new Date(c.made_ms).toLocaleDateString();
        var x = document.createElement('button');
        x.className = 'fx';
        x.textContent = '✕';
        x.title = 'Revoke';
        x.onclick = function() {
          postJSON('/dav-clients/revoke', { id: c.id })
            .then(function() { loadDav(); });
        };
        row.appendChild(nm); row.appendChild(u); row.appendChild(x);
        list.appendChild(row);
      });
    })
    .catch(function() {});
}

document.getElementById('dav-add').onclick = function() {
  var st = document.getElementById('dav-status');
  var n = document.getElementById('dav-name').value.trim();
  if (!n) { st.textContent = 'name required'; return; }
  st.textContent = '';
  busy(this, postJSON('/dav-clients', { name: n }))
    .then(function(r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function(d) {
      var box = document.getElementById('dav-new');
      box.innerHTML = '';
      var t = document.createElement('div');
      t.textContent = 'Password for ' + d.name + ' (shown once):';
      var pw = document.createElement('div');
      pw.className = 'pw';
      pw.textContent = d.password;
      var url = document.createElement('div');
      url.textContent = 'URL: ' + location.origin + d.url + '   Username: ' + (CFG.ship || 'your ship name');
      box.appendChild(t); box.appendChild(pw); box.appendChild(url);
      box.classList.remove('hidden');
      document.getElementById('dav-name').value = '';
      loadDav();
    })
    .catch(function() { st.textContent = 'mint failed'; });
};

// sync: wake the sync pass (Google, followed, shared) and refetch the
// ICS feeds
var syncBtn = document.getElementById('sync-btn');
syncBtn.onclick = function() {
  syncBtn.disabled = true;
  syncBtn.style.opacity = '0.4';
  postJSON('/google/sync').catch(function() {});
  var done = function() {
    syncBtn.disabled = false;
    syncBtn.style.opacity = '';
    refresh();
  };
  postJSON('/sync-feeds').then(done, done);
};

var clockBtn = document.getElementById('clock-btn');
function syncClockBtn() { clockBtn.textContent = H12 ? '12h' : '24h'; }
syncClockBtn();
clockBtn.onclick = function() {
  H12 = !H12;
  try { localStorage.setItem('cal-h12', H12 ? '1' : '0'); } catch (e) {}
  syncClockBtn();
  load();
};

// ---- header timezone selector -------------------------------------
dispSel.onchange = function() {
  var z = dispSel.value;
  poke({ action: 'config', zone: z }, function(ok) {
    if (!ok) { syncDispZone(); return; }
    CFG.zone = (z === 'none') ? '' : z;
    mkfmt();
    syncDispZone();
    if (zoneSel.options.length) zoneSel.options[0].textContent = 'Calendar default (' + (CFG.zone || 'UTC') + ')';
    load();
  });
};

// header timezone indicator: clicking opens the timezone selector dropdown
var globeBtn = document.getElementById('globe-btn');
var browserZone = '';
try { browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}

function syncZoneIndicator() {
  if (!globeBtn) return;
  var cur = CFG.zone || 'UTC';
  globeBtn.title = 'Calendar timezone: ' + cur + ' — click to change';
  globeBtn.setAttribute('aria-label', 'Calendar timezone: ' + cur + '. Change timezone');
}

function openZonePicker(sel) {
  sel = sel || dispSel;
  if (!sel) return false;
  if (!zonesLoaded) loadZones();
  if (typeof sel.focus === 'function') sel.focus();
  if (typeof sel.showPicker === 'function') {
    try { sel.showPicker(); return true; } catch (e) {}
  }
  if (typeof sel.click === 'function') sel.click();
  return true;
}

function adoptBrowserZone() {
  if (!browserZone) return;
  var known = [].some.call(dispSel.options, function(o) { return o.value === browserZone; });
  if (!known) { alert('The ship does not know the zone ' + browserZone); return; }
  if (dispSel.value === browserZone) return;
  dispSel.value = browserZone;
  dispSel.onchange();
}

syncZoneIndicator();
globeBtn.onclick = function() { openZonePicker(dispSel); };
dispSel.addEventListener('mousedown', function() { if (!zonesLoaded) loadZones(); });
dispSel.addEventListener('focus', function() { if (!zonesLoaded) loadZones(); });
// ---- end header timezone selector ---------------------------------

function pad2(x) { return ('0' + x).slice(-2); }

var editCtx = null;

// the kinds the form builds; an event of another kind (rrule from an
// import or Google, cron from a raw poke) keeps its rule as it came
var FORM_KINDS = ['once', 'daily', 'weekly', 'monthly', 'monthly-nth', 'yearly', 'every'];
function ymd(p) { return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); }
// input type=color takes #rrggbb only
function hex6(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#4a6a8a'; }

// a kind the form cannot build gets an option of its own, so an edit
// that leaves the repeat alone keeps it
function keptKindOption(k) {
  var o = kindSel.querySelector('option[data-kept]');
  if (o) o.remove();
  if (!k || FORM_KINDS.indexOf(k) >= 0) return;
  o = document.createElement('option');
  o.value = k; o.dataset.kept = '1';
  o.textContent = k === 'rrule' ? 'As imported (its own rule)' : 'As made (' + k + ')';
  kindSel.appendChild(o);
}

// the color follows the calendar until the user picks one
var colorTouched = false;
var fColor = document.getElementById('f-color');
var fCal = document.getElementById('f-cal');
fColor.addEventListener('input', function() { colorTouched = true; });
fCal.addEventListener('change', function() {
  if (!colorTouched && !(editCtx && editCtx.meta.color)) fColor.value = hex6(calColor(fCal.value));
  callHintText = ''; callHintWarn = false;
  renderCallUI();
  syncCallPrompt();
});

// ---- Google Calendar-style date/time & duration controls ------------
var fDateEl = document.getElementById('f-date');
var fTimeEl = document.getElementById('f-time');
var fEndTimeEl = document.getElementById('f-end-time');
var fDurEl = document.getElementById('f-dur');
var fDurBtn = document.getElementById('f-dur-btn');
var fDurRow = document.getElementById('f-dur-row');
var fEndDateEl = document.getElementById('f-end-date');
var fDaysNEl = document.getElementById('f-days-n');
var fDaysBadge = document.getElementById('f-days-badge');
var fZoneBtn = document.getElementById('f-zone-btn');
var fZoneWrap = document.getElementById('f-zone-wrap');

function syncEndFromDur() {
  var dur = Math.max(0, Math.round(Number(fDurEl.value) || 0));
  var res = endTimeFromStartDur(fTimeEl.value, dur);
  fEndTimeEl.value = res.end;
  fDurBtn.textContent = formatDurBadge(dur) + (res.extraDays ? ' (+' + res.extraDays + 'd)' : '');
}
function syncEndDateFromSpan() {
  var span = Math.max(1, Math.round(Number(fDaysNEl.value) || 1));
  var end = endDateFromStartSpan(fDateEl.value, span);
  if (end) fEndDateEl.value = end;
  fDaysBadge.textContent = span > 1 ? span + ' days' : '';
}
function syncTimeUI() {
  syncEndFromDur();
  syncEndDateFromSpan();
}
fTimeEl.addEventListener('input', syncEndFromDur);
fTimeEl.addEventListener('change', syncEndFromDur);
fDurEl.addEventListener('input', syncEndFromDur);
fDurEl.addEventListener('change', syncEndFromDur);
fEndTimeEl.addEventListener('change', function() {
  var d = durFromStartEnd(fTimeEl.value, fEndTimeEl.value);
  if (d === null) return;
  fDurEl.value = d;
  syncEndFromDur();
});
fEndTimeEl.addEventListener('input', function() {
  var d = durFromStartEnd(fTimeEl.value, fEndTimeEl.value);
  if (d === null) return;
  fDurEl.value = d;
  var res = endTimeFromStartDur(fTimeEl.value, d);
  fDurBtn.textContent = formatDurBadge(d) + (res.extraDays ? ' (+' + res.extraDays + 'd)' : '');
});
fDurBtn.onclick = function() {
  var open = fDurRow.classList.toggle('hidden') === false;
  fDurBtn.classList.toggle('active', open);
  if (open) fDurEl.focus();
};
fDateEl.addEventListener('input', syncEndDateFromSpan);
fDateEl.addEventListener('change', syncEndDateFromSpan);
fDaysNEl.addEventListener('input', syncEndDateFromSpan);
fDaysNEl.addEventListener('change', syncEndDateFromSpan);
function onEndDateChanged() {
  var span = spanFromStartEndDates(fDateEl.value, fEndDateEl.value);
  if (span === null) return;
  if (span < 1) {
    fDaysNEl.value = 1;
    fEndDateEl.value = fDateEl.value;
    fDaysBadge.textContent = '';
  } else {
    fDaysNEl.value = span;
    fDaysBadge.textContent = span > 1 ? span + ' days' : '';
  }
}
fEndDateEl.addEventListener('input', onEndDateChanged);
fEndDateEl.addEventListener('change', onEndDateChanged);
fZoneBtn.onclick = function() {
  var open = fZoneWrap.classList.toggle('hidden') === false;
  syncTimeLabel();
  if (open) zoneSel.focus();
};

// ---- 1-click video conferencing (Trunk/Groundwire call & Google Meet) ----
var fCall = document.getElementById('f-call');
var fCallPrompt = document.getElementById('f-call-prompt');
var fCallPromptText = document.getElementById('f-call-prompt-text');
var fCallConnect = document.getElementById('f-call-connect');
var callLink = '';
var callTalonRoom = '';
var callHintText = '';
var callHintWarn = false;
var meetPromptShown = false;
var copyTimer = null;

function syncCallPrompt() {
  if (!fCall || !fCallPrompt) return;
  var effCall = fCall.value || (meetPromptShown ? 'meet' : '');
  var gStatus = typeof googleSettings !== 'undefined' ? googleSettings : null;
  var p = googleMeetPrompt(cat, effCall, fCal.value, CALS, gStatus);
  if (!p) {
    fCallPrompt.classList.add('hidden');
    fCallPromptText.textContent = '';
    fCallConnect.textContent = '';
    fCallConnect.classList.add('hidden');
    return;
  }
  fCallPromptText.textContent = p.text;
  if (p.action) {
    fCallConnect.textContent = p.action;
    fCallConnect.classList.remove('hidden');
  } else {
    fCallConnect.textContent = '';
    fCallConnect.classList.add('hidden');
  }
  fCallPrompt.classList.remove('hidden');
}
if (fCallConnect) {
  fCallConnect.addEventListener('click', function(e) {
    e.preventDefault();
    openGoogleSettings();
  });
}

function setCallSelect(m) {
  m = m || {};
  callLink = m.conference || '';
  callTalonRoom = m.talon_room || '';
  callHintText = '';
  callHintWarn = false;
  meetPromptShown = false;
  fCall.querySelector('option[value="keep"]').hidden = !callLink;
  fCall.value = callLink ? 'keep' : (m.call || '');
  renderCallUI();
  syncCallPrompt();
}
function renderCallUI() {
  var val = fCall.value;
  var gStatus = typeof googleSettings !== 'undefined' ? googleSettings : null;
  var disconnected = !!(gStatus && !gStatus.connected);
  var curCal = CALS[fCal.value];
  var isGoogle = !!(curCal && curCal.kind === 'google' && !curCal.readonly);
  var hasGoogle = !!firstWritableGoogleCal(CALS);
  var noneBox = document.getElementById('f-call-none');
  var card = document.getElementById('f-call-card');
  var provEl = document.getElementById('f-call-provider');
  var linkEl = document.getElementById('f-call-link');
  var subEl = document.getElementById('f-call-sub');
  var copyBtn = document.getElementById('f-call-copy');
  var hintEl = document.getElementById('f-call-hint');
  var meetBtn = document.getElementById('f-call-meet');
  var restoreBtn = document.getElementById('f-call-restore');

  if (!val) {
    noneBox.classList.remove('hidden');
    card.classList.add('hidden');
    card.classList.remove('warn');
    meetBtn.classList.toggle('muted', disconnected || (!isGoogle && !(!editCtx && hasGoogle)));
    restoreBtn.classList.toggle('hidden', !callLink);
    hintEl.textContent = callHintText;
    hintEl.classList.toggle('warn', callHintWarn);
    return;
  }
  noneBox.classList.add('hidden');
  card.classList.remove('hidden');
  if (val === 'keep' && callLink) {
    var p = conferenceProvider(callLink, callTalonRoom);
    card.classList.remove('warn');
    provEl.textContent = p.label;
    linkEl.href = callLink;
    linkEl.textContent = callLink;
    linkEl.title = callLink;
    linkEl.classList.remove('hidden');
    subEl.textContent = '';
    copyBtn.classList.remove('hidden');
  } else if (val === 'talon') {
    card.classList.remove('warn');
    provEl.textContent = 'Trunk / Groundwire call';
    linkEl.classList.add('hidden');
    subEl.textContent = 'Shareable browser link will be created when you save';
    copyBtn.classList.add('hidden');
  } else if (val === 'meet') {
    provEl.textContent = 'Google Meet';
    linkEl.classList.add('hidden');
    copyBtn.classList.add('hidden');
    if (isGoogle && !disconnected) {
      card.classList.remove('warn');
      subEl.textContent = callHintText || 'Google Meet link will be created on sync';
    } else {
      card.classList.add('warn');
      subEl.textContent = disconnected
        ? 'Connect your Google account in Settings to create a Google Meet link'
        : 'Select a Google-linked calendar below to create a Google Meet link';
    }
  } else {
    noneBox.classList.remove('hidden');
    card.classList.add('hidden');
  }
}
document.getElementById('f-call-talon').onclick = function() {
  meetPromptShown = false;
  fCall.value = 'talon';
  callHintText = ''; callHintWarn = false;
  renderCallUI();
  syncCallPrompt();
};
document.getElementById('f-call-meet').onclick = function() {
  var gStatus = typeof googleSettings !== 'undefined' ? googleSettings : null;
  var disconnected = !!(gStatus && !gStatus.connected);
  var curCal = CALS[fCal.value];
  if (!disconnected && curCal && curCal.kind === 'google' && !curCal.readonly) {
    meetPromptShown = false;
    fCall.value = 'meet';
    callHintText = ''; callHintWarn = false;
    renderCallUI();
    syncCallPrompt();
    return;
  }
  var gcal = firstWritableGoogleCal(CALS);
  if (!disconnected && !editCtx && gcal) {
    meetPromptShown = false;
    fCal.value = gcal;
    if (!colorTouched) fColor.value = hex6(calColor(gcal));
    fCall.value = 'meet';
    callHintText = 'Using ' + (CALS[gcal].name || gcal) + ' · Meet link created on sync';
    callHintWarn = false;
    renderCallUI();
    syncCallPrompt();
    return;
  }
  if (!disconnected && editCtx && gcal) {
    meetPromptShown = false;
    callHintText = 'Switch this event to a Google-linked calendar below to use Google Meet.';
    callHintWarn = true;
    renderCallUI();
    syncCallPrompt();
    return;
  }
  if (typeof loadGoogleStatus === 'function' && !gStatus) loadGoogleStatus();
  if (fCallPrompt) {
    meetPromptShown = true;
    callHintText = ''; callHintWarn = false;
  } else {
    callHintText = 'Link a Google calendar in Settings to create Google Meet links.';
    callHintWarn = true;
  }
  renderCallUI();
  syncCallPrompt();
};
document.getElementById('f-call-remove').onclick = function() {
  meetPromptShown = false;
  fCall.value = '';
  callHintText = ''; callHintWarn = false;
  renderCallUI();
  syncCallPrompt();
};
document.getElementById('f-call-restore').onclick = function() {
  if (!callLink) return;
  meetPromptShown = false;
  fCall.value = 'keep';
  callHintText = ''; callHintWarn = false;
  renderCallUI();
  syncCallPrompt();
};
document.getElementById('f-call-copy').onclick = function() {
  if (!callLink) return;
  var btn = this;
  var mark = function() {
    btn.classList.add('copied');
    btn.title = 'Copied!';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(function() { btn.classList.remove('copied'); btn.title = 'Copy meeting link'; }, 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(callLink).then(mark, function() { toast('Clipboard unavailable'); });
  } else {
    toast('Clipboard unavailable');
  }
};
fCall.addEventListener('change', function() {
  meetPromptShown = false;
  var gStatus = typeof googleSettings !== 'undefined' ? googleSettings : null;
  if (fCall.value === 'meet' && typeof loadGoogleStatus === 'function' && !gStatus) loadGoogleStatus();
  renderCallUI();
  syncCallPrompt();
});

function renderGuestPills(m) {
  var box = document.getElementById('f-guests-pills');
  box.innerHTML = '';
  var others = objs(m && m.guests).concat(objs(m && m.ships)).filter(function(g) { return !g.self && (g.name || g.email || g.ship); });
  others.forEach(function(g) {
    var pill = document.createElement('span');
    pill.className = 'guest-pill';
    pill.textContent = g.name || g.email || g.ship;
    var st = document.createElement('span');
    st.className = 'gp-st';
    st.textContent = '· ' + (GUEST_ST[g.status] || 'no answer');
    pill.appendChild(st);
    box.appendChild(pill);
  });
}

// the priority select: None, High, Medium, Low, plus the task's own number
// when it is another one (a client may send any of 1 to 9)
function setPriSelect(p) {
  var sel = document.getElementById('f-pri');
  sel.querySelectorAll('option[data-kept]').forEach(function(o) { o.remove(); });
  if (p && !sel.querySelector('option[value="' + p + '"]')) {
    var o = document.createElement('option'); o.value = p; o.dataset.kept = '1';
    o.textContent = p + ' (' + priBand(p) + ')'; sel.appendChild(o);
  }
  sel.value = String(p || 0);
}

// the editor opens and closes through these. A click just after it
// closed (the second of a double-clicked Save) lands on the grid, and
// must not open a blank one there
var modalClosedAt = 0, modalOpener = null, formAtOpen = '';
// what the form holds, to tell a changed one from one left as opened
function formState() {
  return JSON.stringify([cat, fAlarms, [].map.call(back.querySelectorAll('input, select, textarea, .day-tog'), function(el) {
    return el.classList.contains('day-tog') ? el.classList.contains('on')
      : (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value;
  })]);
}
var saving = false, formGen = 0;
function showModal() {
  // Save stays off while another save is out (+finish turns it on)
  fSave.disabled = saving;
  formGen++;
  alarmSel.value = ''; alarmInputs('');
  syncTimeLabel();
  modalOpener = document.activeElement;
  back.classList.add('open');
  formAtOpen = formState();
  document.getElementById('f-name').focus();
}
// ask: an Escape or a backdrop click, which can be a slip, asks before
// it throws away a changed form
function closeModal(ask) {
  if (ask && formState() !== formAtOpen && !confirm('Discard your changes?')) return;
  var inside = back.contains(document.activeElement);
  back.classList.remove('open');
  modalClosedAt = Date.now();
  if (inside && modalOpener && document.contains(modalOpener)) modalOpener.focus();
}
trapTab(document.getElementById('modal'));
// the time is a wall clock in the event's own zone: say which, when that
// is not the calendar's, since the grid shows the calendar's
function syncTimeLabel() {
  var z = zoneSel.value, mine = CFG.zone || 'UTC', shown = z === 'none' ? 'UTC' : z || mine;
  document.getElementById('lbl-time').textContent = shown === mine ? 'At time' : 'At time (' + shown + ')';
  if (fZoneBtn) {
    fZoneBtn.textContent = z ? (z === 'none' ? 'UTC' : z) : 'Time zone';
    fZoneBtn.classList.toggle('active', !!z || (fZoneWrap && !fZoneWrap.classList.contains('hidden')));
  }
}
zoneSel.addEventListener('change', syncTimeLabel);
// Enter in a field saves, Ctrl or Cmd+Enter in the note. Not in a select,
// a button, or the reminder inputs, which have their own Add
document.getElementById('modal').addEventListener('keydown', function(e) {
  if (e.key !== 'Enter' || e.isComposing) return;
  var t = e.target;
  if (t.tagName === 'TEXTAREA' ? !(e.ctrlKey || e.metaKey)
      : t.tagName !== 'INPUT' || /^(button|checkbox|radio|color|file)$/.test(t.type) || t.closest('#f-alarm-custom, #f-alarm-when')) return;
  e.preventDefault();
  fSave.click();
});

function openModal(opts) {
  if (Date.now() - modalClosedAt < 400) return;
  opts = opts || {};
  editCtx = null;
  lastEventCat = 'timed';
  fAlarms = [];
  setPriSelect(0);
  keptKindOption('');
  document.getElementById('edit-scope').classList.remove('on');
  var p = opts.date || parts(Date.now());
  document.getElementById('f-date').value = ymd(p);
  document.getElementById('f-name').value = '';
  document.getElementById('f-note').value = '';
  document.getElementById('f-loc').value = '';
  document.getElementById('f-guests').value = '';
  renderGuestPills(null);
  fCal.value = pickCal(CALS, 'default');
  setCallSelect({});
  document.getElementById('f-tags').value = '';
  document.getElementById('f-count').value = 0;
  document.getElementById('f-until').value = '';
  document.getElementById('f-days-n').value = 1;
  document.getElementById('f-dur').value = 60;
  fDurRow.classList.add('hidden');
  fDurBtn.classList.remove('active');
  document.getElementById('f-bmonth').value = p.m;
  document.getElementById('f-bday').value = p.d;
  document.getElementById('f-time').value = opts.time || '09:00';
  kindSel.value = opts.kind || 'once';
  document.getElementById('f-period').value = 60;
  document.getElementById('f-day').value = p.d;
  document.getElementById('f-ord').value = 'first';
  document.getElementById('f-month').value = p.m;
  document.getElementById('f-yday').value = p.d;
  var w = WD[(new Date(pserial(p) * MS_DAY).getUTCDay() + 6) % 7];
  daysDiv.querySelectorAll('.day-tog').forEach(function(t) { setTog(t, t.dataset.d === w); });
  dowSel.value = w;
  keptZoneOption('');
  zoneSel.value = '';
  fZoneWrap.classList.add('hidden');
  fColor.value = hex6(calColor(fCal.value));
  colorTouched = false;
  document.getElementById('f-due').value = '';
  document.getElementById('f-done').checked = false;
  document.getElementById('f-status').textContent = '';
  setCat(opts.cat || 'timed');
  showModal();
}

function openEdit(d, target) {
  var dm = d.meta || {};
  // what the form does not show rides along untouched: location, the
  // feed a row came from, a rule the form cannot build
  editCtx = { id: d.id, home: d.cal, idx: target.idx, l: target.l, series: isSeries(d), meta: dm,
              args: d.args || {}, count: d.count || 0, before: d.before || 0,
              due_ms: d.due_ms || 0, done_ms: d.done_ms || 0 };
  fAlarms = (d.alarms || []).map(function(a) { return Object.assign({}, a); });
  // the occurrence's wall clock in the event's own frame: all-day in
  // date space, timed in its zone (UTC when it has none)
  editCtx.occ = d.cat === 'allday' ? msToUTC(target.l)
    : parts(target.l, zoneFmt(d.zone && d.zone !== 'none' ? d.zone : 'UTC'));
  document.getElementById('f-status').textContent = '';
  document.getElementById('f-name').value = dm.name || '';
  document.getElementById('f-note').value = dm.note || '';
  document.getElementById('f-loc').value = dm.location || '';
  document.getElementById('f-guests').value = guestText(objs(dm.guests).concat(objs(dm.ships)));
  renderGuestPills(dm);
  if (d.cal) fCal.value = d.cal;
  setCallSelect(dm);
  document.getElementById('f-tags').value = (dm.tags || []).join(', ');
  fColor.value = hex6(safeColor(dm.color) || calColor(d.cal));
  colorTouched = false;
  fDurRow.classList.add('hidden');
  fDurBtn.classList.remove('active');
  fZoneWrap.classList.add('hidden');
  document.getElementById('f-due').value = '';
  document.getElementById('f-done').checked = false;
  // what another form left: a priority, a birthday's day. A task and a
  // date set their own below
  setPriSelect(0);
  var od = new Date(target.l || Date.now());
  document.getElementById('f-bmonth').value = od.getMonth() + 1;
  document.getElementById('f-bday').value = od.getDate();

  // edit scope only for a recurring series, always back on "all"
  document.getElementById('edit-scope').classList.toggle('on', editCtx.series);
  document.querySelector('input[name="scope"][value="all"]').checked = true;

  if (d.cat === 'todo') {
    var du = d.due_ms ? dueParts(d.due_ms) : null;
    editCtx.dueDate = du ? ymd(du) : '';
    document.getElementById('f-due').value = editCtx.dueDate;
    document.getElementById('f-done').checked = !!d.done;
    setPriSelect(d.priority || 0);
    // sane defaults underneath, should the kind be switched to an event
    keptKindOption('');
    kindSel.value = 'once';
    document.getElementById('f-date').value = du ? editCtx.dueDate : ymd(parts(Date.now()));
    document.getElementById('f-time').value = '09:00';
    document.getElementById('f-dur').value = 60;
    document.getElementById('f-days-n').value = 1;
    document.getElementById('f-count').value = 0;
    setCat('todo');
    showModal();
    return;
  }
  if (d.cat === 'date') {
    document.getElementById('f-bmonth').value = d.month || 1;
    document.getElementById('f-bday').value = d.day || 1;
    setCat('date');
    showModal();
    return;
  }
  // a rule the form can build shows in its fields; any other rides as is
  var shown = d.kind === 'rrule' ? formFromRrule((d.args || {}).rrule) : null;
  var kind = shown ? shown.kind : d.kind;
  keptKindOption(kind);
  kindSel.value = kind;
  var a = shown ? shown.args : (d.args || {});
  var sp = msToUTC(d.start_ms);
  editCtx.startDate = ymd(sp);
  document.getElementById('f-date').value = ymd(sp);
  var atMin = (a.at !== undefined) ? a.at : (sp.hh * 60 + sp.mm);
  editCtx.startTime = pad2(Math.floor(atMin / 60)) + ':' + pad2(atMin % 60);
  document.getElementById('f-time').value = editCtx.startTime;
  // an event with a fixed end (every single one from Google, CalDAV or
  // an import) shows its length; both ends are wall clock in one zone
  document.getElementById('f-dur').value = d.fin === 'to'
    ? Math.max(0, Math.round((d.end_ms - d.start_ms) / 6e4)) : (d.dur_min || 0);
  document.getElementById('f-days-n').value = d.span_days || 1;
  document.getElementById('f-count').value = d.count || 0;
  document.getElementById('f-until').value = '';
  document.getElementById('f-period').value = a.period || 60;
  document.getElementById('f-day').value = kind === 'monthly' ? (a.day || 1) : 1;
  if (kind === 'monthly-nth') {
    document.getElementById('f-ord').value = a.ord || 'first';
    dowSel.value = a.day || 'mon';
  }
  if (kind === 'yearly') {
    document.getElementById('f-month').value = a.month || 1;
    document.getElementById('f-yday').value = a.day || 1;
  }
  daysDiv.querySelectorAll('.day-tog').forEach(function(t) { setTog(t, (a.days || []).indexOf(t.dataset.d) >= 0); });
  var z = d.zone === 'none' ? 'none' : (d.zone || '');
  keptZoneOption(z);
  zoneSel.value = z;
  setCat(d.cat);
  showModal();
}

document.getElementById('add-btn').onclick = function() {
  openModal(state.view === 'tasks' ? { cat: 'todo' } : {});
};
// a repeat ends after a count or by a date, not both: setting one clears
// the other
document.getElementById('f-until').addEventListener('input', function(e) { if (e.target.value) document.getElementById('f-count').value = 0; });
document.getElementById('f-count').addEventListener('input', function(e) { if (+e.target.value) document.getElementById('f-until').value = ''; });
document.getElementById('modal-close').onclick = function() { closeModal(); };
backdropClose(back, function() { closeModal(true); });

// an RRULE as the form's own repeat, when it is one the form builds:
// daily, weekly on days, monthly on a day or an nth weekday, yearly on a
// date; COUNT is the count field. ~ (null) for anything else.
var RR_DAY = { MO: 'mon', TU: 'tue', WE: 'wed', TH: 'thu', FR: 'fri', SA: 'sat', SU: 'sun' };
var RR_ORD = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '-1': 'last' };
function formFromRrule(text) {
  var p = {};
  (text || '').split(';').forEach(function(kv) {
    var i = kv.indexOf('='); if (i > 0) p[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1).toUpperCase();
  });
  delete p.COUNT;
  if (p.INTERVAL === '1') delete p.INTERVAL;
  if (p.WKST === 'MO') delete p.WKST;
  var keys = Object.keys(p).sort().join(',');
  if (keys === 'FREQ' && p.FREQ === 'DAILY') return { kind: 'daily', args: {} };
  if (keys === 'BYDAY,FREQ' && p.FREQ === 'WEEKLY') {
    var days = p.BYDAY.split(',').map(function(d) { return RR_DAY[d]; });
    return days.every(Boolean) ? { kind: 'weekly', args: { days: days } } : null;
  }
  if (keys === 'BYMONTHDAY,FREQ' && p.FREQ === 'MONTHLY' && /^([1-9]|[12][0-9]|3[01])$/.test(p.BYMONTHDAY)) {
    return { kind: 'monthly', args: { day: +p.BYMONTHDAY } };
  }
  if (keys === 'BYDAY,FREQ' && p.FREQ === 'MONTHLY') {
    var m = /^(-1|[1-4])(MO|TU|WE|TH|FR|SA|SU)$/.exec(p.BYDAY);
    return m ? { kind: 'monthly-nth', args: { ord: RR_ORD[m[1]], day: RR_DAY[m[2]] } } : null;
  }
  if (keys === 'BYMONTH,BYMONTHDAY,FREQ' && p.FREQ === 'YEARLY' && /^\d+$/.test(p.BYMONTH) && /^\d+$/.test(p.BYMONTHDAY)) {
    return { kind: 'yearly', args: { month: +p.BYMONTH, day: +p.BYMONTHDAY } };
  }
  return null;
}

// the kind-specific args object, keyed the way the kind file reads them
function kindArgs(k, tv) {
  if (FORM_KINDS.indexOf(k) < 0) return (editCtx && editCtx.args) || {};
  var a = {};
  if (k === 'weekly') {
    a.days = [].slice.call(daysDiv.querySelectorAll('.on')).map(function(t) { return t.dataset.d; });
  }
  if (k === 'monthly') a.day = +document.getElementById('f-day').value;
  if (k === 'monthly-nth') {
    a.ord = document.getElementById('f-ord').value;
    a.day = dowSel.value;
  }
  if (k === 'yearly') {
    a.month = +document.getElementById('f-month').value;
    a.day = +document.getElementById('f-yday').value;
  }
  if (k === 'every') a.period = +document.getElementById('f-period').value || 60;
  if (k !== 'once' && k !== 'every') a.at = (+tv[0]) * 60 + (+tv[1]);
  return a;
}

// a number field as a whole number in its min..max, or null with the
// reason in the status line (the ship reads only whole numbers; "2.5"
// or "-1" would quietly be none)
function whole(id) {
  var el = document.getElementById(id);
  var n = Number(el.value);
  var lo = el.min === '' ? 0 : +el.min, hi = el.max === '' ? Infinity : +el.max;
  if (el.value.trim() !== '' && Number.isInteger(n) && n >= lo && n <= hi) return n;
  var lab = document.querySelector('label[for="' + id + '"]');
  document.getElementById('f-status').textContent =
    (lab ? lab.textContent : id) + ': a whole number' + (hi < Infinity ? ' from ' + lo + ' to ' + hi : ' from ' + lo + ' up');
  el.focus();
  return null;
}

var fSave = document.getElementById('f-save');
fSave.onclick = function() {
  if (fSave.disabled) return;
  var st = document.getElementById('f-status');
  var name = document.getElementById('f-name').value.trim();
  if (!name) { st.textContent = 'name required'; return; }
  // the event's meta as it was, with what the form shows written over
  var meta = Object.assign({}, editCtx ? editCtx.meta : {},
    { name: name, note: document.getElementById('f-note').value });
  if (!meta.note) delete meta.note;
  meta.location = document.getElementById('f-loc').value.trim();
  if (!meta.location) delete meta.location;
  // guests, only when the field changed: an untouched field leaves meta's
  // list (and so Google's) alone. A guest kept keeps their answer; the
  // owner and guests without an email (ships) stay
  // ships go under meta ships, which the calendar sends as invitations
  // itself; emails under meta guests, which Google mails
  var gText = document.getElementById('f-guests').value;
  var oldGuests = objs(editCtx && editCtx.meta.guests);
  var oldShips = objs(editCtx && editCtx.meta.ships);
  if (cat !== 'todo' && cat !== 'date' && gText.split(',').map(function(x) { return x.trim(); }).filter(Boolean).join(', ') !== guestText(oldGuests.concat(oldShips))) {
    var names = gText.split(',').map(function(x) { return x.trim(); }).filter(Boolean);
    var ships = names.filter(function(x) { return x.charAt(0) === '~'; });
    var emails = names.filter(function(x) { return x.charAt(0) !== '~'; });
    var badShip = ships.filter(function(x) { return !/^~[a-z]{3,6}(-{1,2}[a-z]{6})*$/.test(x); });
    if (badShip.length) { st.textContent = 'not a ship name: ' + badShip[0]; return; }
    var bad = emails.filter(function(e) { return !/^[^\s@,;:"<>]+@[^\s@,;:"<>]+\.[^\s@,;:"<>]+$/.test(e); });
    if (bad.length) { st.textContent = 'not an email or ship: ' + bad[0]; return; }
    var byShip = {};
    oldShips.forEach(function(g) { if (g.ship) byShip[g.ship] = g; });
    var nextShips = oldShips.filter(function(g) { return g.self; });
    ships.forEach(function(x) { var had = byShip[x]; if (!(had && had.self)) nextShips.push(had || { ship: x, status: 'needs-action' }); });
    if (nextShips.length || oldShips.length) meta.ships = nextShips;
    if (emails.length && !(CALS[fCal.value] && CALS[fCal.value].kind === 'google')) {
      st.textContent = 'Email guests need a calendar linked to Google'; return;
    }
    var byEmail = {};
    oldGuests.forEach(function(g) { if (g.email) byEmail[g.email.toLowerCase()] = g; });
    var next = oldGuests.filter(function(g) { return g.self || !g.email; });
    emails.forEach(function(e) {
      var had = byEmail[e.toLowerCase()];
      if (had && had.self) return;
      next.push(had || { email: e, status: 'needs-action' });
    });
    if (emails.length || oldGuests.length) meta.guests = next;
  }
  // a call asked for: the calendar's sync makes it (Google makes a Meet on
  // the push, trunk a Talon call's link). Keep leaves the link the event
  // has; any other choice drops it, and a Talon room with it
  var call = fCall.value;
  if (cat === 'timed' && call !== 'keep') {
    var gStatus = typeof googleSettings !== 'undefined' ? googleSettings : null;
    if (call === 'meet' && (!(CALS[fCal.value] && CALS[fCal.value].kind === 'google') || (gStatus && !gStatus.connected))) {
      syncCallPrompt();
      var mp = googleMeetPrompt(cat, call, fCal.value, CALS, gStatus);
      if (mp && mp.action) {
        st.textContent = mp.text + ' ';
        var link = document.createElement('a');
        link.href = '#google';
        link.textContent = mp.action;
        link.onclick = function(e) { e.preventDefault(); openGoogleSettings(); };
        st.appendChild(link);
      } else {
        st.textContent = 'Google Meet needs a calendar linked to Google';
      }
      return;
    }
    if (call) meta.call = call; else delete meta.call;
    delete meta.conference; delete meta.talon_room;
    meta.note = dropJoinLine(meta.note);
    if (!meta.note) delete meta.note;
  }
  var tags = parseTags(document.getElementById('f-tags').value);
  if (tags.length) meta.tags = tags; else delete meta.tags;
  if (colorTouched) meta.color = fColor.value;
  var body = { action: 'add-event', cat: cat, meta: meta };
  if (fCal.value) body.cal = fCal.value;

  if (cat === 'todo') {
    var duv = document.getElementById('f-due').value;
    // an untouched date keeps the due moment it came with, time and all
    if (editCtx && editCtx.due_ms && duv === editCtx.dueDate) body.due_ms = editCtx.due_ms;
    else if (duv) { var dp = duv.split('-'); body.due_ms = Date.UTC(+dp[0], +dp[1] - 1, +dp[2]); }
    if (document.getElementById('f-done').checked) body.done_ms = (editCtx && editCtx.done_ms) || Date.now();
    body.priority = +document.getElementById('f-pri').value || 0;
  } else if (cat === 'date') {
    body.month = +document.getElementById('f-bmonth').value;
    body.day = whole('f-bday');
    if (body.day === null) return;
  } else {
    var k = kindSel.value;
    var dv = document.getElementById('f-date').value;
    if (!dv) { st.textContent = 'date required'; return; }
    var p = dv.split('-');
    var tv = (document.getElementById('f-time').value || '00:00').split(':');
    body.kind = k;
    body.start_ms = (cat === 'timed' && timedStart(k))
      ? Date.UTC(+p[0], +p[1] - 1, +p[2], +tv[0], +tv[1])
      : Date.UTC(+p[0], +p[1] - 1, +p[2]);
    var need = { monthly: 'f-day', yearly: 'f-yday', every: 'f-period' }[k];
    if (need && whole(need) === null) return;
    body.args = kindArgs(k, tv);
    if (k === 'weekly' && !body.args.days.length) { st.textContent = 'pick weekdays'; return; }
    if (cat === 'timed') {
      var zone = zoneSel.value;
      if (zone) body.zone = zone;
      body.fin = 'dur';
      body.dur_min = whole('f-dur');
      if (body.dur_min === null) return;
    } else {
      body.span_days = whole('f-days-n');
      if (body.span_days === null) return;
    }
    if (k !== 'once') {
      var cnt = whole('f-count');
      if (cnt === null) return;
      var uv = document.getElementById('f-until').value;
      if (cnt > 0 && !uv) body.count = cnt;
      if (uv) {
        var up = uv.split('-');
        // the last moment of that day: the server keeps what starts on
        // or before it
        body.until_ms = Date.UTC(+up[0], +up[1] - 1, +up[2] + 1) - 1;
      }
    }
  }

  // a new event's id is made here, so a refusal on record can be matched
  // to it and not to someone else's change
  if (!editCtx) body.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + '@' + (CFG.ship || 'calendar');
  var savedId = editCtx ? editCtx.id : body.id, savedAt = Date.now();
  var gen = formGen;
  var finish = function(ok) {
    saving = false;
    fSave.disabled = false;
    if (!ok) {
      // the ship did not take it. The form comes back as it was left,
      // unless another form has been opened since: it holds that one now
      toast('Could not save "' + name + '": the ship did not answer');
      if (!back.classList.contains('open') && gen === formGen) {
        st.textContent = 'not saved: the ship did not answer';
        back.classList.add('open');
      }
      refresh();
      return;
    }
    st.textContent = '';
    toast('Saved "' + name + '"');
    afterChange();
    // a poke is acknowledged before it is read; had the ship refused it,
    // the reason is in its record
    setTimeout(function() { sayRefusal(savedId, savedAt); }, 1500);
  };
  // the form closes and says so at once; the ship is told behind it.
  // Save stays off until the ship has the change
  closeModal();
  saving = true;
  fSave.disabled = true;
  toast('Saving "' + name + '"…');
  if (cat === 'todo' && state.view === 'tasks') {
    var cur = editCtx && lastTasks.filter(function(t) { return t.id === editCtx.id && t.cal === editCtx.home; })[0];
    // everything the form holds, reminders too: the row is what the form
    // opens from next, and a field left out here would be saved away
    var patch = { name: name, note: meta.note || '', tags: meta.tags || [], meta: meta, due_ms: body.due_ms || 0,
                  done: !!body.done_ms, done_ms: body.done_ms || 0, priority: body.priority || 0,
                  alarms: fAlarms.map(function(a) { return Object.assign({}, a); }) };
    if (meta.color) patch.color = safeColor(meta.color);
    if (cur) Object.assign(cur, patch);
    renderTasks(cur ? lastTasks : lastTasks.concat([Object.assign({ id: '', cal: body.cal || '', color: '', alarms: [], cat: 'todo', pending: true }, patch)]));
  }

  body.alarms = fAlarms.map(function(a) { return Object.assign({}, a); });
  if (!editCtx) { poke(body, finish); return; }

  var scopeEl = document.querySelector('input[name="scope"]:checked');
  var scope = (editCtx.series && scopeEl) ? scopeEl.value : 'all';
  // the first occurrence and all that follow is the whole series
  if (scope === 'following' && !editCtx.idx) scope = 'all';

  if (scope === 'all') {
    body.action = 'edit-event';
    body.id = editCtx.id;
    body.home = editCtx.home;
    poke(body, finish);
  } else if (scope === 'following') {
    // one action on the ship: the old series ends before this occurrence
    // and a new one starts on it, keeping the skips that fall after. An
    // unchanged count is the old one's rest.
    body.action = 'split-event';
    body.id = editCtx.id;
    body.home = editCtx.home;
    body.idx = editCtx.idx;
    if (body.count && body.count === editCtx.count) body.count = Math.max(1, body.count - editCtx.before);
    poke(body, finish);
  } else {
    // only this one: the occurrence becomes the series' own exception
    // (a RECURRENCE-ID) at the form's day and time, so a Google meeting
    // moves for its guests too
    var only = { action: 'edit-at', id: editCtx.id, home: editCtx.home, at_ms: editCtx.l,
                 cat: cat, meta: body.meta, kind: 'once', alarms: body.alarms };
    if (cat === 'timed') {
      only.start_ms = Date.UTC(+p[0], +p[1] - 1, +p[2], +tv[0], +tv[1]);
      if (body.zone) only.zone = body.zone;
      only.fin = 'dur'; only.dur_min = body.dur_min;
    } else {
      only.start_ms = Date.UTC(+p[0], +p[1] - 1, +p[2]);
      only.span_days = body.span_days || 1;
    }
    poke(only, finish);
  }
};

// the date field follows the scope: the series' first day for all of
// it, the tapped occurrence's day for one or from one on, so moving one
// occurrence to another day is a change of the date. A kind whose start
// holds the time of day (every N minutes, a kept rule) takes the
// occurrence's time too; the others take theirs from the args
document.querySelectorAll('input[name="scope"]').forEach(function(r) {
  r.onchange = function() {
    if (!editCtx || !editCtx.series) return;
    var all = r.value === 'all';
    document.getElementById('f-date').value = all ? editCtx.startDate : ymd(editCtx.occ);
    if (cat === 'timed' && timedStart(kindSel.value)) {
      document.getElementById('f-time').value = all ? editCtx.startTime : pad2(editCtx.occ.hh) + ':' + pad2(editCtx.occ.mm);
    }
    syncTimeUI();
  };
});

// the page stays current while it is open: changes from Google, CalDAV
// and peers, new invitations, a new day. Not while something is open
// that a redraw would disturb
function wake() {
  if (!state.y || document.hidden || dragState || pendingMoves > 0 ||
      (moveBack && moveBack.classList.contains('open')) ||
      !pop.classList.contains('hidden') ||
      back.classList.contains('open') || settingsBack.classList.contains('open')) return;
  refresh(); loadInvites();
}
document.addEventListener('visibilitychange', wake);
setInterval(wake, 5 * 60000);

// ---- boot ---------------------------------------------------------

function boot() {
  mkfmt();
  syncDispZone();
  var q = new URLSearchParams(location.search);
  var v = q.get('view');
  var dt = (q.get('date') || '').split('-');
  if (VIEWS.indexOf(v) >= 0) state.view = v;
  loadTags();
  loadInvites();
  if (dt.length === 3 && +dt[0] > 1970 && +dt[1] >= 1 && +dt[1] <= 12 && +dt[2] >= 1 && +dt[2] <= 31) {
    state.y = +dt[0]; state.m = +dt[1]; state.d = +dt[2];
    load();
    return;
  }
  goToday();
}

getJSON('/config.json')
  .then(function(cfg) {
    configLoaded = true;
    CFG.zone = cfg.zone || '';
    CFG.ball = cfg.ball || '';
    CFG.ship = cfg.ship || '';
    CFG.title = cfg.title || 'Calendar';
    document.title = CFG.title;
    loadZones();
    loadCals();
    loadGoogleStatus();
    boot();
  })
  .catch(boot);

// browser notifications: the kernel's service worker and push routes.
// The ship's reminders fiber sends to every subscription the kernel
// holds, so turning this on is the whole client side.
(function() {
  var btn = document.getElementById('push-toggle');
  var say = function(t) { document.getElementById('push-status').textContent = t; };
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
    btn.disabled = true;
    say(window.isSecureContext ? 'This browser has no web push' : 'Web push needs https');
    return;
  }
  // register() settles while the worker still installs; subscribe needs
  // it active, so wait for ready like furum does
  var swReady = navigator.serviceWorker.register('/grubbery/push/sw', { scope: '/apps/calendar' })
    .then(function() { return navigator.serviceWorker.ready; });
  var post = function(u, b) {
    return fetch(u, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  };
  var sub = null;
  function show(on) {
    btn.textContent = on ? 'Turn notifications off' : 'Turn notifications on';
    say(on ? 'On in this browser' : '');
  }
  swReady.then(function(reg) { return reg.pushManager.getSubscription(); })
    .then(function(s) { sub = s; show(!!sub); })
    .catch(function() { show(false); });
  btn.onclick = function() {
    var p;
    if (sub) {
      var id = null;
      try { id = localStorage.getItem('cal-push-sub'); } catch (e) {}
      p = (id ? post('/grubbery/push/unsubscribe', { sub_id: id }) : Promise.resolve())
        .then(function() { return sub.unsubscribe(); })
        .then(function() {
          try { localStorage.removeItem('cal-push-sub'); } catch (e) {}
          sub = null; show(false);
        });
    } else {
      var made = null;
      p = swReady.then(function(reg) {
        return fetch('/grubbery/push/vapid-key', { credentials: 'include' })
          .then(function(r) { if (!r.ok) throw new Error('push is not set up on this ship'); return r.text(); })
          .then(function(key) {
            var raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
            var arr = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
            return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: arr });
          });
      }).then(function(s) {
        made = s;
        var k = s.toJSON();
        return post('/grubbery/push/subscribe', { endpoint: k.endpoint, p256dh: k.keys.p256dh, auth: k.keys.auth });
      }).then(function(r) { if (!r.ok) throw new Error('the ship refused the subscription'); return r.json(); })
        .then(function(d) {
          sub = made;
          try { if (d.sub_id) localStorage.setItem('cal-push-sub', d.sub_id); } catch (e) {}
          show(true);
        })
        .catch(function(e) {
          // the ship never heard of a subscription it refused; drop the browser's half too
          if (made && !sub) made.unsubscribe();
          throw e;
        });
    }
    busy(btn, p).catch(function(e) { toast('Notifications: ' + ((e && e.message) || 'failed')); });
  };
})();
