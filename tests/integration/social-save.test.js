import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { enqueueOperation } from '../../src/progression/operations.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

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
  const [parent] = world.flowers;
  world.flowers = [];
  world.bushes = [];
  world.trees = world.trees.filter(tree => tree.x > 19);
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', moisture: 0.5, fertility: 0.7,
    grass: 0.7, wear: 0, shore: false, shallow: 0, shade: 0, puddle: 0, twigs: 0 });
  Object.assign(world.nest, { x: 18, y: 10 });
  Object.assign(world.character, { x: 10, y: 9, previousX: 10, previousY: 9,
    action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 9 },
    hunger: 12, energy: 90, light: 62, lastBuildTick: 598, lastNestWorkTick: 598, memory: [] });
  for (let x = 9; x <= 12; x++) {
    tileAt(world, x, 11).wear = 0.5;
    if (x > 9) world.flowerSeeds.push({ x, y: 10, kind: 1, id: world.nextFlowerSeedId++,
      age: 220, flight: 0, heritage: { ...parent.heritage, bloomTime: 'any' }, parents: [parent.id] });
  }
  return world;
}

test('道のそばで3株の開花を見て自分で種を拾いに行く。発芽前と運搬途中から再開しても一致する', () => {
  const w = roadside(), resumed = restored(w);
  for (const world of [w, resumed]) {
    stepWorld(world, 2);
    assert.equal(world.flowerSeeds.length, 0);
    assert.equal(world.flowers.length, 3);
    assert.equal(world.social.learned.path.length, 0);
    for (const flower of world.flowers) Object.assign(flower, { phase: 'bud', progress: 0.99999 });
    for (let seen = 1; seen <= 3; seen++) {
      stepWorld(world, 20);
      assert.equal(world.social.learned.path.length, seen);
    }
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
});

test('花を贈っても株や地面を変えず、同じ株の飾りを二重に贈らない', () => {
  const world = createWorld({ seed: '贈り物の朝' });
  const flower = world.flowers.find(item => item.phase === 'bloom');
  const garden = structuredClone(world);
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
  assert.equal(world.social.decoration.color, flower.heritage.color);
  stepWorld(garden);
  for (const key of ['flowers', 'flowerSeeds', 'tiles', 'trees', 'seeds', 'bushes', 'rngState']) {
    assert.deepEqual(world[key], garden[key], key);
  }
  assert.equal(world.progress.saveTick, world.tick);
});

test('予約中に花が散ったら飾りも交流も追加しない', () => {
  const world = createWorld();
  const flower = world.flowers.find(item => item.phase === 'bloom');
  queue(world, { type: 'gift', id: flower.id });
  flower.phase = 'seed';
  stepWorld(world);
  assert.equal(world.progress.lastResult.ok, false);
  assert.equal(world.social.decoration, null);
  assert.equal(world.social.history.gift.total, '0');
  assert.equal(world.records.memories.some(entry => entry.type === 'gift'), false);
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
    s => { s.history.gift.days = 3; },
    s => { s.learned.path = [0, 0, 0]; },
    s => { s.packed = true; },
    s => { s.days.push({ day: 1, awake: 2, leisure: 3, chases: 0, forageSteps: 0 }); },
  ]) {
    const changed = structuredClone(world);
    change(changed.social);
    assert.equal(validateWorld(changed).ok, false, String(change));
  }
});
