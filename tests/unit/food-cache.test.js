import test from 'node:test';
import { bindPrimary } from '../../src/simulation/actors.js';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';
import { MAX_SEEDS } from '../../src/core/config.js';
import { describeAction } from '../../src/ui/narrative.js';
import { initializeFoodCaches, foodStockPlan, foodRetrievalPlan, canStoreFruitAt,
  storeCarriedFruit, retrieveCachedFruit, updateFoodCaches } from '../../src/character/food-cache.js';

function garden() {
  const world = createWorld({ seed: '食料置き場', season: 'spring' });
  world.simulationVersion = 40;
  initializeFoodCaches(world);
  world.tick = 600;
  world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: 0.5,
    moisture: 0.45, fertility: 0.5, shade: 0, wear: 0, puddle: 0, shallow: 0, litter: 0, twigs: 0 });
  const tree = { ...world.trees[0], x: 12, y: 10, fruit: 3, growth: 1, vitality: 1 };
  world.trees = [tree]; world.flowers = []; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0, twigs: 0, comfort: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], carrying: null, carryingFrom: null,
    hunger: 15, energy: 95, light: 90, wetness: 0, actionTicks: 0, moveCooldown: 0,
    lastLeisureTick: 600, lastBuildTick: 600, lastCacheTick: 0, memory: [] });
  return world;
}

function advance(world, ticks = 1) {
  for (let i = 0; i < ticks; i++) { world.tick++; stepCharacter(world); }
}

function until(world, predicate, ticks = 180) {
  for (let i = 0; i < ticks && !predicate(); i++) advance(world);
  assert.ok(predicate(), `${ticks}tick以内に条件に到達`);
}

function fruit(heritage = neutralHeritage(), freshness = 1) { return { freshness, heritage: structuredClone(heritage) }; }

test('実を実歩行で採り、完了時だけ一個置き、回収後の食事まで在庫を二重に使わない', () => {
  const world = garden(), tree = world.trees[0], originalHeritage = structuredClone(tree.heritage);
  advance(world);
  assert.equal(world.character.intent, 'stockForage');
  assert.equal(world.foodCaches.length, 0);
  assert.equal(tree.fruit, 3);
  assert.match(describeAction(world), /蓄え/);
  until(world, () => world.character.intent === 'storeFruit');
  assert.equal(tree.fruit, 2);
  assert.equal(world.character.carrying, 'fruit');
  assert.equal(world.foodCaches.length, 0);
  assert.match(describeAction(world), /食料置き場/);
  until(world, () => world.stats.fruitStored === 1);
  const cache = world.foodCaches[0];
  assert.equal(cache.fruits.length, 1);
  assert.deepEqual(cache.fruits[0].heritage, originalHeritage);
  assert.equal(world.character.carrying, null);
  assert.ok(world.stats.steps > 2);
  assert.equal(tree.fruit + cache.fruits.length, 3);
  Object.assign(world.character, { hunger: 60, target: null, path: [] });
  advance(world);
  assert.equal(world.character.intent, 'retrieveFruit');
  until(world, () => world.stats.fruitRecovered === 1);
  assert.equal(world.foodCaches.length, 0);
  assert.equal(world.character.carrying, 'fruit');
  assert.deepEqual(world.character.fruitHeritage, originalHeritage);
  until(world, () => world.stats.meals === 1);
  assert.equal(world.stats.fruitRecovered, 1);
  assert.equal(world.stats.fruitHarvested, 1);
  assert.equal(tree.fruit, 2);
  assert.equal(world.seeds.length, 1);
  assert.equal(world.seeds[0].heritage.family, originalHeritage.family);
  assert.equal(world.seeds[0].heritage.generation, originalHeritage.generation + 1);
});

test('採集・運搬・収納・回収の途中の再開は同じ行動と資源収支になる', () => {
  const world = garden();
  advance(world);
  const checkpoints = [structuredClone(world)];
  until(world, () => world.character.intent === 'storeFruit');
  checkpoints.push(structuredClone(world));
  until(world, () => world.character.intent === 'storeFruit' && world.character.path.length === 0);
  advance(world, 5);
  checkpoints.push(structuredClone(world));
  until(world, () => world.stats.fruitStored === 1);
  Object.assign(world.character, { hunger: 60, target: null, path: [] });
  advance(world, 4);
  checkpoints.push(structuredClone(world));
  for (const original of checkpoints) {
    const resumed = bindPrimary(JSON.parse(JSON.stringify(original)));
    advance(original, 100); advance(resumed, 100);
    assert.deepEqual(resumed, original);
  }
});

test('出発前の雨・夜・消耗・満杯では備蓄せず、途中の空腹では実を食事へ回す', () => {
  for (const configure of [w => w.weather = 'rain', w => w.tick = 1600,
    w => w.character.hunger = 28, w => w.character.energy = 60, w => w.character.light = 55]) {
    const world = garden(); configure(world);
    assert.equal(foodStockPlan(world), null);
  }
  const full = garden();
  full.foodCaches = [{ x: 8, y: 10, fruits: [fruit(), fruit(), fruit()] },
    { x: 10, y: 8, fruits: [fruit(), fruit(), fruit()] }];
  assert.equal(foodStockPlan(full), null);
  const world = garden();
  until(world, () => world.character.intent === 'storeFruit');
  world.character.hunger = 49;
  advance(world);
  assert.equal(world.character.intent, 'carry');
  assert.equal(world.foodCaches.length, 0);
  assert.equal(world.character.carrying, 'fruit');
  until(world, () => world.stats.meals === 1);
  assert.equal(world.stats.fruitStored, 0);
});

test('対象の消失と濡れの変化で採集・収納・回収を取り消す', () => {
  const sourceGone = garden(); advance(sourceGone);
  sourceGone.trees = [];
  advance(sourceGone);
  assert.notEqual(sourceGone.character.intent, 'stockForage');
  assert.equal(sourceGone.stats.fruitHarvested, 0);
  const flooded = garden();
  until(flooded, () => flooded.character.intent === 'storeFruit');
  tileAt(flooded, flooded.character.target.x, flooded.character.target.y).shallow = 0.4;
  advance(flooded);
  assert.equal(flooded.character.intent, 'carry');
  assert.equal(flooded.stats.fruitStored, 0);
  const gone = garden();
  gone.foodCaches = [{ x: 8, y: 10, fruits: [fruit()] }];
  gone.character.hunger = 60;
  advance(gone);
  assert.equal(gone.character.intent, 'retrieveFruit');
  gone.foodCaches = [];
  advance(gone);
  assert.notEqual(gone.character.intent, 'retrieveFruit');
  assert.equal(gone.stats.fruitRecovered, 0);
});

test('傷む一実だけを種と土へ返し、上限でも増殖せず、湿りで早く傷む', () => {
  const world = garden(), heritage = world.trees[0].heritage;
  world.foodCaches = [{ x: 8, y: 10, fruits: [fruit(heritage, 0.00001), fruit(heritage)] }];
  const fertility = tileAt(world, 8, 10).fertility;
  updateFoodCaches(world);
  assert.equal(world.stats.fruitSpoiled, 1);
  assert.equal(world.foodCaches[0].fruits.length, 1);
  assert.equal(world.seeds.length, 1);
  assert.equal(world.seeds[0].heritage.family, heritage.family);
  assert.equal(world.seeds[0].heritage.generation, heritage.generation + 1);
  assert.ok(tileAt(world, 8, 10).fertility > fertility);
  updateFoodCaches(world);
  assert.equal(world.seeds.length, 1);
  world.seeds = Array.from({ length: MAX_SEEDS }, () => ({ x: 8, y: 10, age: 0 }));
  world.foodCaches[0].fruits[0].freshness = 0.00001;
  updateFoodCaches(world);
  assert.equal(world.seeds.length, MAX_SEEDS);
  assert.equal(world.foodCaches.length, 0);
  assert.equal(world.stats.fruitSpoiled, 2);
  const dry = garden(), wet = structuredClone(dry);
  for (const w of [dry, wet]) w.foodCaches = [{ x: 8, y: 10, fruits: [fruit()] }];
  Object.assign(tileAt(wet, 8, 10), { moisture: 0.9, puddle: 0.6, shallow: 0.3 });
  updateFoodCaches(dry); updateFoodCaches(wet);
  assert.ok(wet.foodCaches[0].fruits[0].freshness < dry.foodCaches[0].fruits[0].freshness);
});

test('置き場所は水・植物を避け、遠方の在庫は回収候補にしない', () => {
  const world = garden(), point = { x: 8, y: 10 };
  assert.equal(canStoreFruitAt(world, point), true);
  tileAt(world, 8, 10).shallow = 0.4;
  assert.equal(canStoreFruitAt(world, point), false);
  tileAt(world, 8, 10).shallow = 0;
  world.foodCaches = [{ x: 25, y: 25, fruits: [fruit()] }];
  assert.equal(foodRetrievalPlan(world), null);
  world.foodCaches[0] = { x: 8, y: 10, fruits: [fruit()] };
  for (const [x, y] of [[7, 10], [9, 10], [8, 9], [8, 11]]) tileAt(world, x, y).terrain = 'water';
  assert.equal(foodRetrievalPlan(world), null);
});

test('完了関数は手ぶら/在庫なしを拒み、採取元不明の実は中立形質だけを保持する', () => {
  const world = garden();
  assert.equal(storeCarriedFruit(world), false);
  assert.equal(retrieveCachedFruit(world), false);
  Object.assign(world.character, { x: 8, y: 10, carrying: 'fruit', fruitHeritage: null });
  assert.equal(storeCarriedFruit(world), true);
  assert.deepEqual(world.foodCaches[0].fruits[0].heritage, neutralHeritage());
  assert.equal(storeCarriedFruit(world), false);
  assert.equal(retrieveCachedFruit(world), true);
  assert.equal(retrieveCachedFruit(world), false);
  assert.equal(world.stats.fruitStored, 1);
  assert.equal(world.stats.fruitRecovered, 1);
});

test('旧39では備蓄を選ばず在庫更新もしない。移行初期化は未知の同名値を採用しない', () => {
  const world = garden();
  world.simulationVersion = 39;
  world.foodCaches = [{ x: 8, y: 10, fruits: [fruit()] }];
  const before = structuredClone(world);
  assert.equal(foodStockPlan(world), null);
  assert.equal(foodRetrievalPlan(world), null);
  updateFoodCaches(world);
  assert.deepEqual(world, before);
  world.character.cacheTarget = { x: 8, y: 10 };
  initializeFoodCaches(world);
  assert.deepEqual(world.foodCaches, []);
  assert.equal(world.character.cacheTarget, null);
  assert.equal(world.character.lastCacheTick, world.tick);
});

test('CHECK-106: 冬の雨宿りも雨の文で伝え、描画用の読み取りで状態を変えない', () => {
  const world = garden();
  world.config.season = 'winter'; world.tick = 1600; world.weather = 'rain';
  Object.assign(world.character, { action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 }, path: [] });
  const snapshot = structuredClone(world);
  assert.match(describeAction(world), /雨/);
  assert.doesNotMatch(describeAction(world), /雪/);
  assert.deepEqual(world, snapshot);
  world.simulationVersion = 39;
  assert.match(describeAction(world), /雨/);
});
