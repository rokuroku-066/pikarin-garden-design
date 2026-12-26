import { neutralHeritage } from '../../src/simulation/heritage.js';
import { flowerTraits } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { expandWorld } from '../../src/simulation/expansion.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { updateFlowers, updateGarden } from '../../src/simulation/ecology.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { windAt } from '../../src/simulation/dispersal.js';
import { findPath, reachableIndices, tileAt, tileIndex } from '../../src/simulation/spatial.js';
import { WIDTH, HEIGHT, INITIAL_WIDTH, INITIAL_HEIGHT, SIMULATION_VERSION, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';

const isAdded = (x, y) => x >= INITIAL_WIDTH || y >= INITIAL_HEIGHT;
const addedCells = WIDTH * HEIGHT - INITIAL_WIDTH * INITIAL_HEIGHT;
const initialTiles = world => Array.from({ length: INITIAL_WIDTH * INITIAL_HEIGHT }, (_, index) =>
  tileAt(world, index % INITIAL_WIDTH, Math.floor(index / INITIAL_WIDTH)));
const otherFields = ({ width, height, tiles, ...rest }) => rest;
const spring = { temperature: 19, growthFactor: 1, leafFall: 0.2 };

// 実際の庭から初期領域を切り出し、座標ごとの地形と配置を保って拡張処理だけを検証する。
function initialRegion(config) {
  const world = createWorld(config);
  world.tiles = initialTiles(world);
  world.width = INITIAL_WIDTH;
  world.height = INITIAL_HEIGHT;
  return world;
}

test(`初期領域のセル・植物・乱数・履歴を保って${WIDTH}×${HEIGHT}へ広がる（CHECK-18）`, () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const config = { seed: `拡張-${climate}`, climate, terrain: 'waterside', richness: 'sparse' };
    const world = initialRegion(config), current = createWorld(config);
    assert.equal(world.width, 32); assert.equal(world.height, 24);
    assert.equal(current.width, WIDTH); assert.equal(current.height, HEIGHT);
    assert.equal(current.simulationVersion, SIMULATION_VERSION);
    assert.equal(current.tiles.length - world.tiles.length, addedCells);
    assert.ok(current.trees.every(tree => tree.heritage && tree.heritage.generation === 0));
    const references = { ...world };
    for (const tile of world.tiles) Object.freeze(tile);
    assert.equal(expandWorld(world), world);
    const kept = initialTiles(world);
    assert.deepEqual(kept, initialTiles(current));
    for (let index = 0; index < kept.length; index++) {
      assert.equal(kept[index], references.tiles[index], '初期領域を再生成しない');
    }
    assert.deepEqual(otherFields(world), otherFields(current));
    for (const key of Object.keys(otherFields(references))) {
      assert.equal(world[key], references[key], `${key}を作り直さない`);
    }
    assert.equal('width' in current.config, false);
    assert.deepEqual(createWorld(config), current, '世界と拡張地形がシードから再現する');
  }
});

test('追加草地は固定シードで決まり、植物や過去の通行・雨・材料を補充しない', () => {
  const world = createWorld({ seed: '追加地面', richness: 'lush', climate: 'wet' });
  const additions = world.tiles.filter((_, index) => isAdded(index % world.width, Math.floor(index / world.width)));
  assert.equal(additions.length, addedCells);
  for (const tile of additions) {
    assert.equal(tile.terrain, 'land');
    for (const key of ['grass', 'moisture', 'fertility']) assert.ok(tile[key] > 0 && tile[key] <= 1);
    for (const key of ['wear', 'visits', 'puddle', 'footprints', 'twigs']) assert.equal(tile[key], 0);
    assert.ok(tile.shade >= 0 && tile.shade <= 1, '出生形質から既存木の日陰を追加地域にも計算する');
    assert.deepEqual(tile.materialTraits, { leafWidth: .5, branchSpread: .5 });
  }
  for (const objects of [world.trees, world.flowers, world.bushes, world.seeds]) {
    assert.ok(objects.every(point => !isAdded(point.x, point.y)));
  }
  const differentSeed = createWorld({ seed: '別の追加地面', richness: 'lush', climate: 'wet' });
  assert.notDeepEqual(tileAt(differentSeed, WIDTH - 1, HEIGHT - 1), tileAt(world, WIDTH - 1, HEIGHT - 1));
});

test('追加した全陸地へ寝床から歩け、初期領域の水辺に接する新セルだけが岸になる', () => {
  const world = initialRegion({ seed: '境界の岸' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false });
  tileAt(world, 31, 8).terrain = 'water';
  tileAt(world, 4, 23).terrain = 'water';
  const before = structuredClone(world.tiles);
  expandWorld(world);
  assert.deepEqual(initialTiles(world), before);
  assert.equal(tileAt(world, 32, 8).shore, true);
  assert.equal(tileAt(world, 4, 24).shore, true);
  assert.equal(tileAt(world, 32, 7).shore, false, '対角だけでは岸にしない');
  assert.equal(tileAt(world, 5, 24).shore, false);
  const reachable = reachableIndices(world, world.nest);
  assert.equal(reachable.size, world.tiles.filter(tile => tile.terrain === 'land').length);
});

test('拡張後の再実行は地面配列や状態を変更せず、二重に広がらない', () => {
  const world = createWorld({ seed: '再拡張しない' }), tiles = world.tiles;
  const before = structuredClone(world);
  assert.equal(expandWorld(world), world);
  assert.equal(world.tiles, tiles);
  assert.deepEqual(world, before);
});

test('東南へつながらない初期領域と対応外の寸法は、変更を残さず拡張を止める', () => {
  for (const reason of ['boundary', 'width', 'tile-count']) {
    const world = initialRegion({ seed: '接続できない庭' });
    if (reason === 'boundary') {
      for (const tile of world.tiles) tile.terrain = 'water';
      tileAt(world, world.nest.x, world.nest.y).terrain = 'land';
      tileAt(world, 31, 0).terrain = 'land'; // 到達不能な陸地だけでは接続とみなさない。
    } else if (reason === 'width') world.width = 31;
    else world.tiles.pop();
    const before = structuredClone(world), tiles = world.tiles;
    assert.throws(() => expandWorld(world), /地図を拡張できません/);
    assert.equal(world.tiles, tiles);
    assert.deepEqual(world, before);
  }
});

test('初期領域では拡張の前後で雨の蓄積・乾燥が一致する', () => {
  const initial = initialRegion({ seed: '初期領域の排水', climate: 'wet' });
  initial.trees = []; initial.flowers = []; initial.bushes = []; initial.seeds = [];
  initial.tick = 600;
  for (const tile of initial.tiles) if (tile.terrain === 'land') {
    Object.assign(tile, { puddle: 0.3, footprints: 0.6, twigs: 0.3 });
  }
  const expanded = structuredClone(initial);
  expandWorld(expanded);
  for (const weather of ['rain', 'sunny']) {
    initial.weather = expanded.weather = weather;
    for (let update = 0; update < 80; update++) {
      updateGarden(initial); updateGarden(expanded);
    }
    assert.deepEqual(initialTiles(expanded), initial.tiles, `${weather}でも初期領域の排水特性を保持`);
    assert.deepEqual(otherFields(expanded), otherFields(initial));
  }
});

test('初期領域の境界を渡って運んだ実を食べ、追加草地へ残した種が自然に発芽する', () => {
  const world = createWorld({ seed: '草地への種運び', richness: 'lush' });
  world.tick = 600;
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  const start = { x: INITIAL_WIDTH - 1, y: INITIAL_HEIGHT - 1 }, target = { x: WIDTH - 1, y: HEIGHT - 1 };
  const path = findPath(world, start, target);
  assert.equal(path.length, WIDTH - INITIAL_WIDTH + HEIGHT - INITIAL_HEIGHT);
  Object.assign(world.character, { ...start, previousX: start.x, previousY: start.y,
    action: 'carry', intent: 'carry', carrying: 'fruit', carryingFrom: { x: 11, y: 13 },
    target, path, actionTicks: 0, moveCooldown: 0, hunger: 60, energy: 90, light: 80 });
  for (let tick = 0; world.character.path.length && tick < 100; tick++) stepWorld(world);
  assert.deepEqual({ x: world.character.x, y: world.character.y }, target);
  assert.ok(tileAt(world, target.x, target.y).visits > 0);
  stepWorld(world, 24);
  assert.equal(world.stats.meals, 1);
  assert.equal(world.seeds.length, 1);
  assert.deepEqual({ x: world.seeds[0].x, y: world.seeds[0].y }, target);
  // 実際の食事で残った種を、追加セルの土と既存発芽規則だけで育てる。
  for (let update = 0; !world.trees.length && update < 500; update++) {
    world.tick += ENVIRONMENT_INTERVAL;
    updateEnvironment(world);
  }
  assert.equal(world.stats.germinations, 1);
  assert.equal(world.trees.length, 1);
  assert.deepEqual({ x: world.trees[0].x, y: world.trees[0].y }, target);
});

test('境界に実在する花と茂みから、追加した適地へ子株が定着する', () => {
  for (const kind of ['flower', 'bush']) {
    const world = createWorld({ seed: `境界の${kind}`, richness: 'lush' });
    world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
    for (let y = 0; y < INITIAL_HEIGHT; y++) for (let x = 0; x < INITIAL_WIDTH; x++) {
      const tile = tileAt(world, x, y);
      Object.assign(tile, { terrain: 'land', wear: 1, shade: 0, moisture: 0.52, fertility: 0.9, puddle: 0 });
    }
    const parent = { id: 0, x: kind === 'flower' ? 31 : 29, y: 21, kind: 1,
      phase: 'seed', progress: 1, vitality: 0.9, reserve: 0.8,
      ...(kind === 'bush' ? { growth: 0.8, shape: 1, heritage: neutralHeritage() } : flowerTraits()) };
    tileAt(world, parent.x, parent.y).wear = 0;
    world.rngState = 1;
    if (kind === 'flower') {
      world.flowers = [parent]; world.nextFlowerId = 1;
      // 境界を越える風向の区間から実更新する。
      for (let attempt = 0; attempt < 32 && windAt(world, parent).dx !== 1; attempt++) world.tick += 400;
      assert.equal(windAt(world, parent).dx, 1, '有限の区間内に境界へ向かう風を得る');
      updateFlowers(world, 1, spring);
      assert.equal(world.stats.windSeedsReleased, 2);
      assert.equal(world.stats.flowersSeeded, 0, '散種した瞬間に子株を作らない');
      for (let i = 0; i < 20 && world.stats.flowersSeeded === 0; i++) {
        world.tick += ENVIRONMENT_INTERVAL;
        updateFlowers(world, 1, spring);
      }
      assert.ok(world.stats.flowersSeeded >= 1);
    } else {
      world.bushes = [parent]; world.nextBushId = 1;
      updateBushes(world, 1, spring);
      assert.equal(world.stats.bushesSeeded, 1);
    }
    const child = (kind === 'flower' ? world.flowers : world.bushes).find(plant => plant.id === 1);
    assert.ok(child && isAdded(child.x, child.y), `${kind}が初期領域の境界を越える`);
    assert.equal(child.phase, 'sprout');
    assert.ok(reachableIndices(world, world.nest).has(tileIndex(world, child.x, child.y)));
  }
});

test('種も親株もない追加草地へ、経過だけで植物を補充しない', () => {
  const world = createWorld({ seed: '種のない草地', richness: 'lush' });
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  for (let update = 0; update < 200; update++) {
    world.tick += ENVIRONMENT_INTERVAL;
    updateEnvironment(world);
  }
  assert.deepEqual([world.trees, world.flowers, world.bushes, world.seeds], [[], [], [], []]);
  assert.equal(world.stats.germinations, 0);
  assert.equal(world.stats.flowersSeeded, 0);
  assert.equal(world.stats.bushesSeeded, 0);
});
