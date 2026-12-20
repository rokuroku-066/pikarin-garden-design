import test from 'node:test';
import assert from 'node:assert/strict';
import { FIREFLY_FADE_TICKS, FIREFLY_RADIUS } from '../../src/simulation/fireflies.js';
import { drawFirefly, fireflyPulse } from '../../src/rendering/fireflies.js';

const first = { id: 0, x: 4, y: 5, phase: 'glow', age: 160, fadeTicks: 0 };
const next = { ...first, id: 1, age: 80, x: first.x + FIREFLY_RADIUS };

function series(firefly, fireflies) {
  return Array.from({ length: 40 }, (_, i) => fireflyPulse(firefly, { tick: 1600 + i, fireflies }).pulse);
}

test('飛行圏が重なると後から来た蛍が少し遅れて光り、離れるともとの調子に戻る', () => {
  const call = series(first, [first]), own = series(next, [next]);
  const answer = series(next, [first, next]);
  const peak = values => values.indexOf(Math.max(...values));
  const difference = values => values.reduce((sum, value, i) => sum + Math.abs(value - call[i]), 0);
  assert.deepEqual(series(first, [next, first]), call);
  assert(peak(answer) > peak(call));
  assert(difference(answer) < difference(own));
  const beside = { ...next, x: first.x };
  assert.deepEqual(series(beside, [first, beside]), call);
  const far = { ...next, x: first.x + 2 * FIREFLY_RADIUS };
  assert.deepEqual(series(far, [first, far]), own);
});

test('出現中や消灯中の蛍の影響は姿とともに薄れ、数が増えても明るさは範囲内', () => {
  const third = { ...next, id: 2, age: 10 };
  const strength = firefly => fireflyPulse(next, { tick: 1608, fireflies: [firefly, next] });
  for (const age of [0, FIREFLY_FADE_TICKS / 2, FIREFLY_FADE_TICKS]) {
    const arriving = strength({ ...first, age });
    const leaving = strength({ ...first, phase: 'fade', fadeTicks: age });
    assert.deepEqual(arriving, leaving);
    assert.equal(arriving.company, strength(first).company * age / FIREFLY_FADE_TICKS);
  }
  assert.deepEqual(series(next, [{ ...first, age: 0 }, next]), series(next, [next]));
  const before = [third, first, next];
  const mixed = series(third, Object.freeze(before));
  assert(mixed.every(pulse => pulse >= 0 && pulse <= 1));
  assert.deepEqual(mixed, series(third, [next, third, first]));
  assert.notDeepEqual(mixed, series(third, [next, third]));
  assert.notDeepEqual(mixed, series(third, [first, third]));
});

test('近くの蛍の光の輪は芯を中心に通常・狭幅で広がり、再描画でも世界を変えない', () => {
  for (const tile of [8, 12]) {
    const world = { tick: 1608, config: { season: 'spring' }, fireflies: [next, first] };
    const before = structuredClone(world);
    const draw = w => {
      const marks = [];
      drawFirefly({ globalAlpha: 1, save() {}, restore() {}, fillRect(x, y, width, height) {
        assert([x, y, width, height].every(Number.isInteger));
        marks.push({ x, y, width, height, color: this.fillStyle });
      } }, first, w, tile);
      return marks;
    };
    const span = marks => Math.max(...marks.map(m => m.width));
    const together = draw(world);
    assert(span(together) > span(draw({ ...world, fireflies: [first] })));
    const widest = together.find(m => m.width === span(together));
    assert.equal(widest.x + (widest.width - 1) / 2, (first.x + 0.5) * tile);
    assert.deepEqual(draw(structuredClone(world)), together);
    assert.deepEqual(world, before);
  }
});
