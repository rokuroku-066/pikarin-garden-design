import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { chooseFlower, updatePollinators, POLLINATION_TICKS } from '../../src/simulation/pollinators.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { saveWorld, loadWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function sample() {
  const world = createWorld();
  world.tick = 600;
  world.flowers.length = 3;
  const [near, far, source] = world.flowers;
  for (const [plant, x] of [[near, 5], [far, 12], [source, 2]]) {
    Object.assign(plant, { x, y: 8, phase: 'bloom', progress: .3 });
    plant.heritage.bloomTime = 'any'; // 花弁の開き方を揃えて、足あとの効果だけを比べる。
  }
  world.butterflies = [{ id: 0, x: 8, y: 8, targetFlowerId: null, lastFlowerId: source.id,
    phase: 'wander', visitTicks: 0, remainingTicks: 500, roamTicks: 1, destination: { x: 8, y: 8 } }];
  world.butterflyTraffic.nextId = 1;
  tileAt(world, 12, 9).flowerGlow = { color: '#ff9588', strength: 1 };
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  return loadWorld(storage).world;
}

test('花あかりは新しい庭の選花の瞬間にだけ使う。踏み跡・資源・乱数は消費しない', () => {
  const w = sample(), b = w.butterflies[0], [near, far] = w.flowers;
  const before = structuredClone(w);
  assert.equal(chooseFlower(w, b, [near, far]), far);
  assert.equal(chooseFlower(w, b, [far, near]), far);
  assert.deepEqual(w, before);
  const old = resume({ ...w, simulationVersion: 51 });
  updatePollinators(old);
  assert.equal(old.butterflies[0].targetFlowerId, near.id);
  updatePollinators(w);
  assert.equal(b.targetFlowerId, far.id);
  assert.deepEqual(w.tiles, before.tiles);
  assert.deepEqual(w.progress, before.progress);
  assert.equal(w.rngState, before.rngState);
  delete tileAt(w, 12, 9).flowerGlow;
  assert.equal(chooseFlower(w, b, w.flowers), near);
  updatePollinators(w);
  assert.equal(b.targetFlowerId, far.id);
  w.flowers.splice(1, 1);
  updatePollinators(w);
  assert.equal(b.phase, 'wander');
  assert.equal(w.stats.butterflyVisits, 0);
});

test('足元の光と上下左右の光を合わせ、斜めや反対の地図端から光を拾わない', () => {
  const w = sample(), b = w.butterflies[0], [near, far] = w.flowers;
  const choose = () => chooseFlower(w, b, [far, near]);
  b.x = 4;
  near.x = 7;
  far.x = 0;
  const glow = { strength: 1, color: '#ff9588' };
  tileAt(w, w.width - 1, 7).flowerGlow = glow;
  tileAt(w, 1, 7).flowerGlow = glow;
  assert.equal(choose(), near);
  tileAt(w, 0, 8).flowerGlow = { ...glow, strength: .25 };
  assert.equal(choose(), near);
  tileAt(w, 0, 7).flowerGlow = glow;
  assert.equal(choose(), far);
  far.pollination = 1;
  assert.equal(choose(), near);
  far.pollination = 0;
  b.lastFlowerId = far.id;
  assert.equal(choose(), near);
  b.lastFlowerId = null;
  near.x = 8;
  delete tileAt(w, 0, 8).flowerGlow;
  delete tileAt(w, 0, 7).flowerGlow;
  assert.equal(choose().id, Math.min(near.id, far.id));
});

test('訪花の途中で再開し、滞在が完了して初めて花粉が次の種に伝わる', () => {
  const w = sample(), b = w.butterflies[0], [, far, source] = w.flowers;
  for (let i = 0; i < 200 && b.visitTicks < POLLINATION_TICKS - 1; i++) {
    w.tick++;
    updatePollinators(w);
  }
  assert.equal(b.visitTicks, POLLINATION_TICKS - 1);
  assert.equal(far.pollen, undefined);
  const restored = resume(w), rain = structuredClone(w);
  rain.weather = 'rain';
  updatePollinators(rain);
  assert.equal(rain.flowers[1].pollen, undefined);
  assert.equal(rain.stats.butterflyVisits, 0);
  stepWorld(w);
  stepWorld(restored);
  assert.deepEqual(restored, w);
  assert.equal(w.stats.butterflyVisits, 1);
  assert.equal(far.pollen.id, source.id);
  const manual = structuredClone(w);
  const mother = manual.flowers[1];
  mother.pollen = { id: manual.flowers[0].id, manual: true, heritage: manual.flowers[0].heritage };
  Object.assign(manual.butterflies[0], { phase: 'flower', lastFlowerId: source.id, targetFlowerId: mother.id,
    destination: null, roamTicks: 0, visitTicks: POLLINATION_TICKS - 1 });
  updatePollinators(manual);
  assert.equal(mother.pollen.id, manual.flowers[0].id);
  far.phase = 'seed';
  assert.ok(releaseFlowerSeeds(w, far) > 0);
  assert.deepEqual(w.flowerSeeds[0].parents, [far.id, source.id]);
  assert.equal(far.pollen, undefined);
});
