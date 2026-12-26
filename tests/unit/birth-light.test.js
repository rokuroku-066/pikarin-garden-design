import test from 'node:test';
import assert from 'node:assert/strict';
import { BIRTH_TICKS, WATCH_TICKS } from '../../src/character/birth.js';
import { birthFrame } from '../../src/rendering/birth-light.js';
import { leafUmbrellas } from '../../src/rendering/outings.js';

function family() {
  const figures = [10, 90].map((x, i) => ({ id: i + 1, point: { x, y: 54 }, scale: 1 }));
  return { figures, birthPoint: { x: 50, y: 52 } };
}

function paint(layout, childId, elapsed, reduced = false) {
  const world = { tick: elapsed + (childId ? BIRTH_TICKS : 0),
    population: { birth: { started: 0, parents: [1, 2], childId } } };
  const before = structuredClone(world);
  const { poses, draw } = birthFrame(world, layout, reduced);
  const marks = [];
  draw({ save() {}, restore() {}, fillRect(x, y, w, h) { marks.push({ x, y, w, h, color: this.fillStyle }); } });
  assert.deepEqual(world, before);
  return { poses: [...poses.values()], marks };
}

test('両親の手の間から産み場所に光を集め、動きを減らすと同じ光と姿勢を保つ', () => {
  const layout = family(), before = structuredClone(layout);
  const start = paint(layout, null, 0), middle = paint(layout, null, 5), end = paint(layout, null, BIRTH_TICKS - 1);
  for (const [i, pose] of middle.poses.entries()) {
    assert.ok(pose.familySunbath.lift > start.poses[i].familySunbath.lift);
    const x = layout.figures[i].point.x;
    assert.ok(middle.marks.some(p => Math.abs(p.x - x) < 10));
  }
  const span = marks => Math.max(...marks.map(p => p.w));
  assert.ok(span(start.marks) < span(end.marks));
  assert.ok(end.marks.every(p => p.x + (p.w - 1) / 2 === layout.birthPoint.x));
  assert.deepEqual(paint(layout, null, 0, true), paint(layout, null, BIRTH_TICKS - 1, true));
  assert.deepEqual(paint(layout, null, 5), middle);
  assert.deepEqual(layout, before);
});

test('誕生後は子の顔の外に光がほどけ、親は子を見て両手を上げ、動いた子を目で追う', () => {
  const layout = family();
  const child = { id: 3, point: { x: 50, y: 52 }, scale: .55 };
  layout.figures.push(child);
  const first = paint(layout, child.id, 0);
  assert.deepEqual(first.poses.map(p => p.facing), ['right', 'left']);
  assert.ok(first.marks.length > 0);
  assert.ok(first.marks.every(p => Math.hypot(p.x + (p.w - 1) / 2 - 50, p.y + (p.h - 1) / 2 - 41) > 11));
  const cheer = paint(layout, child.id, 6);
  assert.ok(cheer.poses.every(p => p.hands.lift > .9 && p.emotion === 'joy'));
  assert.deepEqual(paint(layout, child.id, 0, true), paint(layout, child.id, WATCH_TICKS - 1, true));
  child.point.x = 122;
  const later = paint(layout, child.id, 14);
  assert.deepEqual(later.poses.map(p => p.facing), ['right', 'right']);
  assert.equal(later.marks.length, 0);
  assert.equal(birthFrame({ population: {} }, layout, false), undefined);
});

test('雨の中を歩き出した子の葉の傘は、親の見守りが終わってから開く', () => {
  const child = { id: 3, point: { x: 50, y: 52 }, scale: .55, pose: { moving: true } };
  const world = { tick: 4805, config: { season: 'spring' }, weather: 'rain', population: { birth: { childId: child.id } },
    characters: [{ id: child.id, character: { path: [] } }] };
  assert.equal(leafUmbrellas(world, [child]).size, 0);
  delete world.population.birth;
  assert.ok(leafUmbrellas(world, [child]).has(child.id));
});
