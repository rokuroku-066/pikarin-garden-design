import assert from 'node:assert/strict';
import test from 'node:test';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { familyFigures } from '../../src/rendering/family-height.js';

const actor = (size, bornTick, origin = 'birth') => ({
  origin, bornTick, traits: { appearance: { size } },
});

test('背くらべでは誕生時の両親を動かさず、庭と同じ背丈で子が育つ（REQ-91）', () => {
  const parents = [actor('small', DAY, 'visitor'), actor('large', 0)];
  const child = actor('medium', 2 * DAY);
  const family = structuredClone([child, parents]);
  for (const [days, height] of [[0, 22], [1, 31], [2, 40], [10, 40]]) {
    const figures = familyFigures(child, parents, days * DAY);
    assert.deepEqual(figures.map(f => f.actor), [parents[0], child, parents[1]]);
    assert.deepEqual(figures.map(f => f.height), [37, height, 43]);
  }
  assert.deepEqual([child, parents], family);
});

test('小柄・標準・大柄のどの組み合わせも両親の間で足元と目印が収まる', () => {
  const sizes = ['small', 'medium', 'large'];
  for (const a of sizes) for (const b of sizes) for (const size of sizes) {
    const child = actor(size, 3 * DAY);
    const parents = [actor(a, 0, 'founder'), actor(b, DAY)];
    let previous = 0;
    for (let tick = 0; tick <= 2 * DAY; tick += DAY / 10) {
      const [left, center, right] = familyFigures(child, parents, tick);
      assert(center.height >= previous && 53 - center.height > 7);
      assert(left.x + 22 * left.scale <= center.x - 22 * center.scale);
      assert(center.x + 22 * center.scale <= right.x - 22 * right.scale);
      previous = center.height;
    }
  }
});
