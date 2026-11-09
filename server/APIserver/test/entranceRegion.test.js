// D-18 (S3.7): the entrance region an admin saves must be what the worker can read (app/worker/region.py):
// a JSON list of >= 3 [x, y] points, normalised 0..1. Anything else is a 400, never stored.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRegion } = require('../src/services/entranceRegion');

test('null / empty clears the region', () => {
  assert.equal(parseRegion(null), null);
  assert.equal(parseRegion(''), null);
});

test('a normalised polygon is accepted and returned as numbers', () => {
  assert.deepEqual(parseRegion([[0, 0.7], [1, 0.7], [1, 1], [0, 1]]), [[0, 0.7], [1, 0.7], [1, 1], [0, 1]]);
  assert.deepEqual(parseRegion('[[0,0.7],[1,0.7],[1,1]]'), [[0, 0.7], [1, 0.7], [1, 1]]);
});

test('bad shapes are rejected', () => {
  for (const bad of [[[0, 0], [1, 1]], [[0, 0], [1, 1], [2, 0]], [[0, 0], [1, 0], [1]], { x: 1 }, 'nope',
    [[0, 0], [1, 0], ['1', 1]], [[0, 0], [1, 0], [NaN, 1]], 5, [[0, 0], [1, 0], [1, -0.1]],
    Array.from({ length: 65 }, (_, i) => [i / 65, 0.5])]) {
    assert.throws(() => parseRegion(bad), /entrance_region/, JSON.stringify(bad));
  }
});
