import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { enqueueOperation } from '../../src/progression/garden.js';
import { saveWorld, loadWorld, validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function queue(world, operation) {
  const result = enqueueOperation(world, operation);
  assert.equal(result.ok, true, result.reason);
}

function restored(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'primary');
  return loaded.world;
}

function roadside() {
  const world = createWorld({ seed: '花の小道' });
  world.tick = 598;
  world.flowers = [];
  world.bushes = [];
  world.trees = world.trees.filter(tree => tree.x > 19);
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', moisture: 0.5, fertility: 0.7,
    grass: 0.7, wear: 0, shore: false, shallow: 0, shade: 0, puddle: 0, twigs: 0 });
  Object.assign(world.nest, { x: 18, y: 10 });
  Object.assign(world.character, { x: 10, y: 9, previousX: 10, previousY: 9,
    action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 9 },
    hunger: 12, energy: 90, light: 76, lastBuildTick: 598, lastNestWorkTick: 598, memory: [] });
  for (const [i, item] of world.progress.seeds.entries()) {
    queue(world, { type: 'path', x: 10 + i, y: 11 });
    queue(world, { type: 'sow', id: item.id, x: 10 + i, y: 10 });
  }
  queue(world, { type: 'path', x: 9, y: 11 });
  return world;
}

test('操作予約を再開し、同じ3株が開花してから自分で拾いに行くまでの学習と種の収支が一致する', () => {
  const w = roadside(), resumed = restored(w);
  for (const world of [w, resumed]) {
    stepWorld(world);
    assert.equal(world.social.witnessed.length, 3);
    assert.equal(world.progress.seeds.length, 0);
    queue(world, { type: 'light', x: 10, y: 10 });
    // 通常の発芽・開花処理を使い、環境更新直前までの待ち時間だけを短縮する。
    for (const seed of world.flowerSeeds) if (!seed.firstGift) seed.age = 220;
    stepWorld(world);
    assert.equal(world.flowers.length, 3);
    assert.equal(world.social.learned.path.length, 0);
    for (const flower of world.flowers) Object.assign(flower, { phase: 'bud', progress: 0.99999 });
    stepWorld(world, 20);
    assert.equal(world.social.learned.path.length, 3);
    assert.equal(world.social.witnessed.length, 0);
    assert.equal(world.records.memories.filter(event => event.type === 'learn-sow').length, 1);
  }
  assert.deepEqual(w, resumed);
  const heritage = w.flowers[0].heritage;
  w.flowerSeeds.push({ id: w.nextFlowerSeedId++, x: 10, y: 9, kind: 1,
    age: 0, flight: 0, heritage, parents: [w.flowers[0].id] });
  const afterLearning = restored(w);
  for (const world of [w, afterLearning]) {
    for (let tick = 0; tick < 120 && !world.social.seed; tick++) stepWorld(world);
    assert.ok(world.social.seed);
    assert.equal(world.flowerSeeds.length, 0);
    assert.equal(world.social.task.kind, 'plant');
  }
  assert.deepEqual(w, afterLearning);
  const carrying = restored(w);
  stepWorld(w, 50);
  stepWorld(carrying, 50);
  assert.deepEqual(carrying, w);
  assert.equal(carrying.flowerSeeds.filter(seed => seed.plantedBy === 'pikarin').length, 1);
  assert.equal(carrying.progress.seeds.length, 0);
});

test('同一刻みの贈り物を再検証し、二度目の操作は贈り物と交流を増やさない', () => {
  const world = createWorld({ seed: '贈り物の朝' });
  const flower = world.flowers.find(item => item.phase === 'bloom');
  queue(world, { type: 'inspect', x: world.nest.x, y: world.nest.y });
  stepWorld(world);
  queue(world, { type: 'gift', id: flower.id });
  queue(world, { type: 'gift', id: flower.id });
  const resumed = restored(world);
  stepWorld(world);
  stepWorld(resumed);
  assert.deepEqual(resumed, world);
  assert.equal(world.progress.lastResult.ok, false);
  assert.equal(world.social.history.gift.total, '1');
  assert.equal(world.social.decoration.family, flower.heritage.family);
  assert.equal(world.records.memories.filter(entry => entry.type === 'gift').length, 1);
  assert.equal(flower.phase, 'seed');
  assert.equal(world.progress.saveTick, world.tick);
});

test('途中の運搬先・所持品・学習や交流記録の破損を復元前に拒否する', () => {
  const world = createWorld({ seed: '持ち物と記憶' });
  const c = world.character, target = { x: c.x, y: c.y };
  Object.assign(c, { action: 'social', intent: 'social', target });
  world.social.task = { kind: 'plant', target, site: { x: c.x + 1, y: c.y } };
  world.social.seed = { id: world.nextFlowerSeedId++, ...target, age: 0, flight: 0, kind: 1, heritage: world.flowers[0].heritage };
  assert.deepEqual(validateWorld(world), { ok: true });
  for (const change of [
    s => { s.task.site = null; },
    s => { s.task.target = { x: 0, y: 1 }; },
    s => { s.task.kind = 'deliver'; },
    s => { s.seed = null; },
    s => { s.seed.flight = 20; },
    s => { s.seed.heritage.generation = -1; },
    s => { s.history.play.total = '-1'; },
    s => { s.history.care.days = 3; },
    s => { s.learned.path = [0, 0, 0]; },
    s => { s.packed = true; },
    s => { s.days.push({ day: 1, awake: 2, leisure: 3, chases: 0, forageSteps: 0 }); },
  ]) {
    const changed = structuredClone(world);
    change(changed.social);
    assert.equal(validateWorld(changed).ok, false, String(change));
  }
});
