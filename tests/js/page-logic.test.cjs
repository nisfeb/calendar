// No browser needed: the page's pure helpers, run from calendar.js as
// shipped. The top of the file (before the shared chrome) touches no DOM.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../../code/nex/calendar/calendar.js'), 'utf8');
const context = vm.createContext({ Intl, Date, Math });
vm.runInContext(source.slice(0, source.indexOf('// ---- shared chrome')), context);
vm.runInContext(source.slice(source.indexOf('// quick-add:'), source.indexOf('window.parseQuickTask')), context);
const c = context;
const plain = x => JSON.parse(JSON.stringify(x));

test('only the ship\'s flag makes an event all-day', () => {
  assert.equal(c.isAllDay({ all: true, l: 0, r: 864e5 }), true);
  assert.equal(c.isAllDay({ all: false, l: 0, r: 25 * 36e5 }), false);
  assert.equal(c.isAllDay({ l: 0, r: 3 * 864e5 }), false);
});

test('guests keep only objects, from a list', () => {
  assert.deepEqual(plain(c.objs([null, { ship: '~zod' }, 'x', 3])), [{ ship: '~zod' }]);
  assert.deepEqual(plain(c.objs('~zod')), []);
  assert.deepEqual(plain(c.objs(undefined)), []);
});

test('quick-add leaves names and plain words alone', () => {
  const today = c.serial(2026, 10, 17);   // a Saturday
  const q = text => plain(c.parseQuickTask(text, today));
  assert.deepEqual(q('Call Tom'), { name: 'Call Tom', due: null, tags: [], priority: 0 });
  assert.equal(q('Call Tod').name, 'Call Tod');
  assert.equal(q('Go to the sun').due, null);
  assert.equal(q('Where we sat').due, null);
  assert.equal(q('Pay rent tomorrow').due, today + 1);
  assert.equal(q('Pay rent tmr').name, 'Pay rent');
  assert.equal(q('Pay rent today').due, today);
  assert.equal(q('Pay rent sunday').due, today + 1);
  assert.equal(q('Pay rent fri').due, today + 6);
  assert.deepEqual(q('Book flights oct 20 #travel !high'), { name: 'Book flights', due: c.serial(2026, 10, 20), tags: ['travel'], priority: 1 });
});

test('chip text is dark on a light color and white on a dark one', () => {
  assert.equal(c.ink('#fbd75b'), '#111');   // Google's banana
  assert.equal(c.ink('#ffffff'), '#111');
  assert.equal(c.ink('#fff'), '#111');
  assert.equal(c.ink('#4a6a8a'), '#fff');   // the default slate
  assert.equal(c.ink('#101541'), '#fff');
  assert.equal(c.ink('#7bd148cc'), '#111');
  assert.equal(c.ink('red; color: x'), '#fff');
});

test('a call taken off drops the join line the ship wrote, and only that', () => {
  const url = 'https://ship.example/apps/trunk/call/e-1a2b';
  const line = 'Join the call in any browser: ' + url;
  assert.equal(c.dropJoinLine(line), '');
  assert.equal(c.dropJoinLine('Agenda\n\n' + line), 'Agenda');
  assert.equal(c.dropJoinLine('Agenda\r\n\r\n' + line), 'Agenda');
  assert.equal(c.dropJoinLine('Agenda\n\n' + line + '\n\nBring notes'), 'Agenda\n\nBring notes');
  assert.equal(c.dropJoinLine(line + '\n\nBring notes'), 'Bring notes');
  assert.equal(c.dropJoinLine('Agenda\n\n' + line + '\n\n' + line.replace('1a2b', '9f')), 'Agenda');
  assert.equal(c.dropJoinLine('Join the call in any browser: soon'), 'Join the call in any browser: soon');
  assert.equal(c.dropJoinLine('See ' + line), 'See ' + line);
  assert.equal(c.dropJoinLine(undefined), '');
});

test('a link or address in angle brackets stays in a plain note', () => {
  assert.equal(c.noteText('Join Microsoft Teams Meeting<https://teams.microsoft.com/l/x>'), 'Join Microsoft Teams Meeting https://teams.microsoft.com/l/x');
  assert.equal(c.noteText('Ask Bo <bo@x.test>'), 'Ask Bo  bo@x.test');
  assert.equal(c.noteText('plain'), 'plain');
});

test('a word in angle brackets is not a tag', () => {
  assert.equal(c.noteText('Bring <snacks> and drinks'), 'Bring <snacks> and drinks');
});

test('pickCal keeps a writable selection, defaults to default, and falls back to first writable', () => {
  const cals = {
    default: { id: 'default', name: 'Calendar', readonly: false },
    work: { id: 'work', name: 'Work', readonly: false },
    shared: { id: 'shared', name: 'Shared', readonly: true },
  };
  assert.equal(c.pickCal(cals, 'work'), 'work');
  assert.equal(c.pickCal(cals, ''), 'default');
  assert.equal(c.pickCal(cals, 'missing'), 'default');
  assert.equal(c.pickCal(cals, 'shared'), 'default');
  assert.equal(c.pickCal({ work: { id: 'work', readonly: false } }, ''), 'work');
  assert.equal(c.pickCal({ shared: { id: 'shared', readonly: true } }, ''), '');
  assert.equal(c.pickCal({}, ''), '');
});

test('viewDays and isTimeView cover week, 4-day, 3-day, and day views', () => {
  assert.equal(c.viewDays('week'), 7);
  assert.equal(c.viewDays('4day'), 4);
  assert.equal(c.viewDays('3day'), 3);
  assert.equal(c.viewDays('day'), 1);
  assert.equal(c.viewDays('month'), 0);
  assert.equal(c.viewDays('tasks'), 0);
  assert.equal(c.viewDays('bogus'), 0);
  assert.equal(c.isTimeView('4day'), true);
  assert.equal(c.isTimeView('3day'), true);
  assert.equal(c.isTimeView('week'), true);
  assert.equal(c.isTimeView('day'), true);
  assert.equal(c.isTimeView('month'), false);
  assert.equal(c.isTimeView('tasks'), false);
});

test('gridDaysFor snaps week to Monday and starts 3-day/4-day/day on the axis date', () => {
  // 2026-12-16 is a Wednesday
  assert.deepEqual(plain(c.gridDaysFor(2026, 12, 16, 7)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
  ]);
  assert.deepEqual(plain(c.gridDaysFor(2026, 12, 16, 4)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19',
  ]);
  assert.deepEqual(plain(c.gridDaysFor(2026, 12, 16, 3)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2026-12-16', '2026-12-17', '2026-12-18',
  ]);
  assert.deepEqual(plain(c.gridDaysFor(2026, 12, 16, 1)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2026-12-16',
  ]);
  // crosses year boundary and leap-day boundary cleanly
  assert.deepEqual(plain(c.gridDaysFor(2026, 12, 30, 4)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2026-12-30', '2026-12-31', '2027-1-1', '2027-1-2',
  ]);
  assert.deepEqual(plain(c.gridDaysFor(2028, 2, 28, 3)).map(d => `${d.y}-${d.m}-${d.d}`), [
    '2028-2-28', '2028-2-29', '2028-3-1',
  ]);
});

test('stepDate moves by contiguous 3-day and 4-day pages', () => {
  assert.deepEqual(plain(c.stepDate('4day', 2026, 12, 14, 1)), { y: 2026, m: 12, d: 18 });
  assert.deepEqual(plain(c.stepDate('4day', 2026, 12, 14, -1)), { y: 2026, m: 12, d: 10 });
  assert.deepEqual(plain(c.stepDate('3day', 2026, 12, 30, 1)), { y: 2027, m: 1, d: 2 });
  assert.deepEqual(plain(c.stepDate('3day', 2027, 1, 2, -1)), { y: 2026, m: 12, d: 30 });
  assert.deepEqual(plain(c.stepDate('week', 2026, 12, 14, 1)), { y: 2026, m: 12, d: 21 });
  assert.deepEqual(plain(c.stepDate('day', 2026, 12, 14, 1)), { y: 2026, m: 12, d: 15 });
  assert.deepEqual(plain(c.stepDate('month', 2026, 12, 14, 1)), { y: 2027, m: 1, d: 1 });
  assert.deepEqual(plain(c.stepDate('tasks', 2026, 12, 14, 1)), { y: 2026, m: 12, d: 14 });
});

test('rangeLabel formats same-month, cross-month, and cross-year ranges', () => {
  assert.equal(c.rangeLabel(c.gridDaysFor(2026, 12, 14, 4)), 'Dec 14 – 17, 2026');
  assert.equal(c.rangeLabel(c.gridDaysFor(2026, 12, 14, 3)), 'Dec 14 – 16, 2026');
  assert.equal(c.rangeLabel(c.gridDaysFor(2026, 11, 29, 4)), 'Nov 29 – Dec 2, 2026');
  assert.equal(c.rangeLabel(c.gridDaysFor(2026, 12, 30, 4)), 'Dec 30, 2026 – Jan 2, 2027');
});
