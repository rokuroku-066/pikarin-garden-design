import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden() {
  const world = createWorld({ seed: '食料置き場の途中保存', season: 'spring' });
  world.tick = 600;
  world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.5,
    moisture: 0.45, fertility: 0.5, shade: 0, wear: 0, puddle: 0, shallow: 0, snow: 0, litter: 0, twigs: 0 });
  const tree = world.trees[0];
  Object.assign(tree, { x: 12, y: 10, fruit: 3, vitality: 1 });
  world.trees = [tree]; world.flowers = []; world.bushes = []; world.seeds = []; world.flowerSeeds = [];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0, twigs: 0, comfort: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], carrying: null, carryingFrom: null,
    hunger: 15, energy: 95, light: 90, wetness: 0, actionTicks: 0, moveCooldown: 0,
    lastLeisureTick: 600, lastBuildTick: 600, lastCacheTick: 0, memory: [] });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function until(world, predicate, maximum = 220) {
  for (let i = 0; i < maximum && !predicate(); i++) stepWorld(world);
  assert.ok(predicate(), `${maximum}tick以内に対象工程へ到達`);
}

function restore(world) {
  assert.deepEqual(validateWorld(world), { ok: true });
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const loaded = loadWorld(store);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function compareContinuation(world, ticks = 180) {
  const copy = restore(world);
  for (let i = 0; i < ticks; i++) {
    stepWorld(world); stepWorld(copy);
    assert.deepEqual(validateWorld(world), { ok: true }, `tick=${world.tick}`);
  }
  assert.deepEqual(copy, world);
}

function storedWorld() {
  const world = garden();
  until(world, () => world.stats.fruitStored === 1);
  return world;
}

test('採集歩行/採取/収納歩行/収納/回収/食事の実途中保存が全状態を一致して再開する（CHECK-96/100）', () => {
  const world = garden(), cases = [];
  stepWorld(world);
  assert.equal(world.character.intent, 'stockForage');
  assert.ok(world.character.path.length);
  cases.push(['採集歩行', structuredClone(world)]);
  until(world, () => world.character.intent === 'stockForage' && world.character.path.length === 0);
  stepWorld(world, 5);
  cases.push(['採取途中', structuredClone(world)]);
  until(world, () => world.character.intent === 'storeFruit');
  assert.ok(world.character.path.length);
  cases.push(['収納歩行', structuredClone(world)]);
  until(world, () => world.character.intent === 'storeFruit' && world.character.path.length === 0);
  stepWorld(world, 5);
  cases.push(['収納途中', structuredClone(world)]);
  until(world, () => world.stats.fruitStored === 1);
  world.character.hunger = 60;
  until(world, () => world.character.intent === 'retrieveFruit' && world.character.path.length === 0);
  stepWorld(world, 5);
  cases.push(['回収途中', structuredClone(world)]);
  until(world, () => world.character.intent === 'carry' && world.character.path.length === 0);
  stepWorld(world, 5);
  cases.push(['食事途中', structuredClone(world)]);
  for (const [label, snapshot] of cases) {
    assert.deepEqual(validateWorld(snapshot), { ok: true }, label);
    compareContinuation(snapshot);
    assert.ok(snapshot.stats.meals >= 1 || snapshot.stats.fruitStored >= 1, label);
  }
});

test('採集先/回収在庫の消失直後と雨/浅瀬による中断直後も保存でき、実を増やさない（CHECK-96/100）', () => {
  const treeGone = garden(); stepWorld(treeGone);
  treeGone.trees = [];
  const before = restore(treeGone);
  stepWorld(treeGone); stepWorld(before);
  assert.deepEqual(before, treeGone);
  assert.equal(treeGone.stats.fruitHarvested, 0);
  assert.notEqual(treeGone.character.intent, 'stockForage');
  compareContinuation(treeGone, 40);

  const cacheGone = storedWorld(); cacheGone.character.hunger = 60;
  until(cacheGone, () => cacheGone.character.intent === 'retrieveFruit');
  cacheGone.foodCaches = [];
  compareContinuation(cacheGone, 60);
  assert.equal(cacheGone.stats.fruitRecovered, 0);

  for (const cause of ['rain', 'shallow', 'hunger']) {
    const world = garden();
    until(world, () => world.character.intent === 'storeFruit');
    if (cause === 'rain') world.weather = 'rain';
    else if (cause === 'hunger') world.character.hunger = 60;
    else {
      const tile = tileAt(world, world.character.target.x, world.character.target.y);
      tile.shore = true; tile.shallow = 0.4;
    }
    stepWorld(world);
    assert.equal(world.character.intent, 'carry', cause);
    assert.equal(world.character.carrying, 'fruit');
    assert.equal(world.stats.fruitStored, 0);
    compareContinuation(world, 80);
    assert.equal(world.stats.fruitHarvested, 1);
  }
});

test('在庫/工程の破損を拒否し、保存失敗で主/予備の原文を上書きしない（CHECK-100）', () => {
  const base = storedWorld(), raw = JSON.stringify(base, null, 1);
  const invalid = [
    w => { delete w.foodCaches; }, w => { w.foodCaches = null; },
    w => { w.foodCaches.push(structuredClone(w.foodCaches[0])); },
    w => { w.foodCaches[0].fruits = []; },
    w => { w.foodCaches[0].fruits = Array.from({ length: 4 }, () => structuredClone(w.foodCaches[0].fruits[0])); },
    w => { w.foodCaches[0].x = -1; },
    w => { w.foodCaches[0].fruits[0].freshness = 0; },
    w => { w.foodCaches[0].fruits[0].freshness = 1.01; },
    w => { delete w.foodCaches[0].fruits[0].freshness; },
    w => { w.foodCaches[0].fruits[0].heritage = null; },
    w => { delete w.foodCaches[0].fruits[0].heritage; },
    w => { w.foodCaches[0].fruits[0].heritage.family = -1; },
    w => { w.foodCaches[0].fruits[0].heritage.leafWidth = 1.01; },
    w => { w.character.lastCacheTick = w.tick + 1; },
    w => { delete w.character.lastCacheTick; },
    w => { delete w.character.cacheTarget; },
    w => { w.character.cacheTarget = { x: 10, y: 10 }; },
    w => { w.stats.fruitStored = -1; },
    w => { delete w.stats.fruitSpoiled; },
  ];
  for (const mutate of invalid) {
    const world = structuredClone(base); mutate(world);
    const store = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: 'backup原文' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, store).ok, false, String(mutate));
    assert.equal(store.getItem(SAVE_KEY), raw);
    assert.equal(store.getItem(BACKUP_KEY), 'backup原文');
    const broken = JSON.stringify(world);
    const fallback = memoryStorage({ [SAVE_KEY]: broken, [BACKUP_KEY]: raw });
    const loaded = loadWorld(fallback);
    assert.equal(loaded.source, 'backup', String(mutate));
    assert.deepEqual(loaded.world, base);
    assert.equal(fallback.getItem(SAVE_KEY), broken);
    assert.equal(fallback.getItem(BACKUP_KEY), raw);
  }
  const collecting = garden(); stepWorld(collecting);
  for (const mutate of [w => w.character.cacheTarget = null,
    w => w.character.carrying = 'fruit', w => w.character.action = 'storeFruit',
    w => w.character.materialKind = 'leaf', w => w.character.target = null]) {
    const world = structuredClone(collecting); mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
  }
});
