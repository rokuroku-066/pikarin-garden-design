import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreWorld, validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { gardenWind } from '../../src/simulation/dispersal.js';
import { treadPlume, updatePlumes } from '../../src/simulation/plumes.js';
import { loadWorld, memoryStorage, saveWorld } from '../support/memory-storage.js';

function clearing() {
  const w = createWorld();
  for (const tile of w.tiles) {
    if (tile.terrain === 'land') Object.assign(tile, { grass: .55, moisture: .5, shade: 0 });
  }
  w.tick = 100;
  return w;
}

test('熟した穂を踏むと道の脇へこぼれ、地図外や踏み固めた道には根づかない', () => {
  const w = clearing();
  const [left, center, right] = w.tiles;
  const rng = w.rngState;
  center.plume = { kind: 'silver', age: 8 };
  right.wear = .3;
  treadPlume(w, { x: 1, y: 0, previousX: 1, previousY: 1 });
  assert.deepEqual(left.plume, { kind: 'silver', age: 1 });
  assert.ok(!center.plume && !right.plume);
  treadPlume(w, { x: 0, y: 0, previousX: 0, previousY: 1 });
  assert.ok(!left.plume && !center.plume);
  left.plume = { kind: 'gold', age: 9 };
  treadPlume(w, { x: 0, y: 0, previousX: 0, previousY: 1 });
  assert.deepEqual(center.plume, { kind: 'gold', age: 1 });
  assert.equal(w.tiles.filter(t => t.plume).length, 1);
  assert.equal(w.rngState, rng);
});

test('同じ風で広がった穂は親の色を保ち、その回には育たない', () => {
  const w = clearing(), bare = structuredClone(w);
  const { dx, dy } = gardenWind(w);
  const parents = [];
  for (let y = 3; y < w.height - 2; y += 6) for (let x = 3; x < w.width - 2; x += 6) {
    const i = y * w.width + x;
    if (w.tiles[i].terrain !== 'land') continue;
    w.tiles[i].plume = { kind: 'gold', age: 6 };
    parents.push({ x, y });
  }
  updatePlumes(w);
  updatePlumes(bare);
  const offspring = w.tiles.flatMap(({ plume }, i) => {
    if (!plume || plume.age === 7 || bare.tiles[i].plume) return [];
    assert.deepEqual(plume, { kind: 'gold', age: 1 });
    return [{ x: i % w.width, y: Math.floor(i / w.width) }];
  });
  assert.ok(offspring.length > 0);
  for (const child of offspring) assert.ok(parents.some(parent => {
    const x = child.x - parent.x, y = child.y - parent.y;
    return [1, 2].includes(x * dx + y * dy) && Math.abs(x * dy - y * dx) <= 1;
  }));
  assert.equal(w.rngState, bare.rngState);
});

test('銀の穂は水に強く、枯れた場所や雪の下では交代する', () => {
  const w = clearing();
  const [a, b, c] = w.tiles;
  a.puddle = b.puddle = .7;
  a.plume = { kind: 'silver', age: 6 };
  b.plume = { kind: 'gold', age: 6 };
  c.plume = { kind: 'silver', age: 16 };
  updatePlumes(w);
  assert.equal(a.plume.age, 7);
  assert.ok(!b.plume && !c.plume);
  w.seasons.snow = .7;
  w.tick += 100;
  updatePlumes(w);
  assert.ok(!w.tiles.some(t => t.plume));
});

test('穂のない庭、途中の保存、同じ初期条件で再現し、不正な記録を拒む', () => {
  const w = createWorld();
  const copy = () => JSON.parse(JSON.stringify(w));
  const old = restoreWorld(copy());
  assert.equal(old.error, null);
  stepWorld(w, 950);
  assert.ok(w.tiles.some(t => t.plume));
  const resumed = restoreWorld(copy());
  assert.equal(resumed.error, null);
  stepWorld(w, 400);
  assert.deepEqual(stepWorld(resumed.world, 400), w);
  assert.deepEqual(stepWorld(old.world, 1350), w);
  const storage = memoryStorage({ primary: JSON.stringify(w) });
  for (const [terrain, kind, age] of [['water', 'silver', 1], ['land', 'red', 1], ['land', 'gold', 0],
    ['land', 'gold', 4.5], ['land', 'gold', 17]]) {
    const bad = copy();
    bad.tiles.find(t => t.terrain === terrain).plume = { kind, age };
    assert.equal(validateWorld(bad).ok, false);
    assert.equal(restoreWorld(bad).world, null);
    assert.equal(saveWorld(bad, storage).ok, false);
    assert.equal(storage.primary, JSON.stringify(w));
    const recovery = loadWorld(memoryStorage({ primary: JSON.stringify(bad), backup: storage.primary }));
    assert.equal(recovery.source, 'backup');
    assert.deepEqual(recovery.world, w);
  }
});
