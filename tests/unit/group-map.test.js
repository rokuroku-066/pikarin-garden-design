import assert from 'node:assert/strict';
import test from 'node:test';
import { groupMarks } from '../../src/rendering/group-map.js';
import { MAX_RESIDENTS } from '../../src/simulation/population.js';

test('番号に対応する色が同じでも今いる群れの印を区別し、再開時も同じ形を使う', () => {
  const groups = Array.from({ length: MAX_RESIDENTS }, (_, i) => ({ id: 5 * i + 1 }));
  const saved = structuredClone(groups);
  const marks = groupMarks(groups);
  const small = [...groupMarks(groups.slice(0, 3)).values()];
  assert.equal(new Set(small.map(m => m.color)).size, 3);
  assert.equal(new Set(small.map(m => m.shape)).size, 3);
  assert.deepEqual([...marks.values()].slice(0, 3), small);
  assert.equal(new Set([...marks.values()].map(m => m.color + '/' + m.shape)).size, groups.length);
  assert.deepEqual(groups, saved);
  assert.deepEqual(groupMarks(saved), marks);
});
