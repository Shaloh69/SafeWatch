'use strict';
// R-2 (owner 2026-11-26): repeating schedules. Pure date expansion (services/repeat.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { expand, semesterOf, MAX_DATES } = require('../src/services/repeat');

test('MWF over two weeks: exactly the Mondays, Wednesdays and Fridays, in order', () => {
  // 2026-11-30 is a Monday
  assert.deepEqual(expand('2026-11-30', '2026-12-11', [1, 3, 5]),
    ['2026-11-30', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09', '2026-12-11']);
});

test('TThS starting on a Monday begins on the Tuesday', () => {
  assert.deepEqual(expand('2026-11-30', '2026-12-06', [2, 4, 6]), ['2026-12-01', '2026-12-03', '2026-12-05']);
});

test('every Monday, the end date included when it is a Monday', () => {
  assert.deepEqual(expand('2026-11-30', '2026-12-14', [1]), ['2026-11-30', '2026-12-07', '2026-12-14']);
});

test('crossing the new year (1st to 2nd semester boundary) keeps the weekdays right', () => {
  assert.deepEqual(expand('2026-12-28', '2027-01-08', [1]), ['2026-12-28', '2027-01-04']);
});

test('a whole first semester of MWF stays well under the cap', () => {
  const d = expand('2026-08-03', '2026-12-18', [1, 3, 5]);
  assert.equal(d[0], '2026-08-03');
  assert.ok(d.length > 50 && d.length < MAX_DATES, `${d.length} dates`);
});

test('bad input is refused with a 400', () => {
  for (const [a, b, days] of [['2026-12-10', '2026-12-01', [1]], ['2026-12-01', '2026-12-10', []], ['2026-12-01', '2026-12-10', [7]],
    ['2026-12-01', '2028-12-10', [1]], ['12/01/2026', '2026-12-10', [1]]]) {
    assert.throws(() => expand(a, b, days), (e) => e.status === 400, `${a} ${b} ${days}`);
  }
});

test('semesterOf finds the semester containing a date, inclusive, else null', () => {
  const sems = [{ id: 1, start_date: '2026-08-03', end_date: '2026-12-18' }, { id: 2, start_date: '2027-01-11', end_date: '2027-05-28' }];
  assert.equal(semesterOf('2026-08-03', sems).id, 1);
  assert.equal(semesterOf('2026-12-18', sems).id, 1);
  assert.equal(semesterOf('2027-03-01', sems).id, 2);
  assert.equal(semesterOf('2026-12-25', sems), null);   // the break between semesters
});
