import { withoutTreeBranches } from '../support/tree-fixtures.js';
import { withoutEmergence } from '../support/emergence-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { expandWorld } from '../../src/simulation/expansion.js';
import { updateEnvironment, updateShade } from '../../src/simulation/environment.js';
import { updateFlowers, updateGarden } from '../../src/simulation/ecology.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { windAt } from '../../src/simulation/dispersal.js';
import { findPath, reachableIndices, tileAt, tileIndex } from '../../src/simulation/spatial.js';
import { WIDTH, HEIGHT, LEGACY_WIDTH, LEGACY_HEIGHT, SIMULATION_VERSION, ENVIRONMENT_INTERVAL } from '../../src/core/config.js';

const legacyWorld = input => createWorld(input, { legacySize: true });
const isAdded = (x, y) => x >= LEGACY_WIDTH || y >= LEGACY_HEIGHT;
const oldTiles = world => Array.from({ length: LEGACY_WIDTH * LEGACY_HEIGHT }, (_, index) =>
  tileAt(world, index % LEGACY_WIDTH, Math.floor(index / LEGACY_WIDTH)));
const otherFields = ({ width, height, tiles, ...rest }) => rest;
const spring = { temperature: 19, growthFactor: 1, leafFall: 0.2 };

// 世代36の出生形質・派生する日陰と37の中立な仕立てを除き、地図拡張そのものを比較する。
function withoutGenerationState(world) {
  const copy = withoutEmergence(world);
  // 拡張した地図と初期量の比較に含めない個体・群れ・進行の記録。
  delete copy.characters;
  delete copy.groups;
  delete copy.nests;
  delete copy.nest.id;
  delete copy.population;
  delete copy.progress;
  delete copy.records;
  delete copy.social;
  for (const flower of copy.flowers) delete flower.bloomed;
  for (const entity of [...copy.tiles, ...copy.trees, ...copy.flowers, ...copy.bushes, copy.nest]) {
    delete entity.heritage; delete entity.materialTraits; delete entity.architecture; delete entity.furnishings;
  }
  delete copy.character.fruitHeritage; delete copy.character.carriedTraits;
  delete copy.character.nestTask; delete copy.character.lastNestWorkTick;
  delete copy.character.gatherTarget;
  delete copy.stats.nestFurnishings; delete copy.stats.nestTendings;
  updateShade(copy);
  return copy;
}

test('新規世界は旧初期地域を保って40×30へ広がり、内部検証だけ旧32×24を作る（CHECK-18）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const config = { seed: `拡張-${climate}`, climate, terrain: 'waterside', richness: 'sparse' };
    const legacy = legacyWorld(config), current = createWorld(config);
    assert.equal(legacy.width, LEGACY_WIDTH); assert.equal(legacy.height, LEGACY_HEIGHT);
    assert.equal(legacy.simulationVersion, 6);
    assert.equal(current.width, WIDTH); assert.equal(current.height, HEIGHT);
    assert.equal(current.simulationVersion, SIMULATION_VERSION);
    assert.equal(current.tiles.length - legacy.tiles.length, 432);
    const projected = withoutGenerationState(current);
    // 計算39の新規世界だけ地上葉を廃止した。他の地形・初期量と拡張は保つ。
    const withoutLitter = tiles => tiles.map(({ litter, ...tile }) => tile);
    assert.deepEqual(withoutLitter(oldTiles(projected)), withoutLitter(legacy.tiles));
    assert.ok(current.tiles.every(tile => tile.litter === 0));
    assert.ok(current.trees.every(tree => tree.heritage && tree.heritage.generation === 0));
    const expected = structuredClone(otherFields(legacy));
    Object.assign(expected.diary[0], { id: 1, x: legacy.character.x, y: legacy.character.y });
    expected.nest.dampExposure = 0;
    expected.abandonedNests = [];
    expected.ornaments = [];
    expected.bird = null;
    expected.personality = { practice: { hop: 0, fruit: 0, pillow: 0, bow: 0 },
      gesture: null, feeling: null, impression: null, dream: null };
    expected.treasures = { items: [], carrying: null, viewing: null };
    expected.deadwood = [];
    expected.stats.nestMoves = 0;
    expected.stats.leafHeaps = 0;
    expected.stats.treesFelled = 0;
    expected.character.inspectFlowerId = null;
    expected.character.gatherSource = null;
    expected.character.cutTarget = null;
    expected.character.lightTarget = null;
    expected.stats.lightGifts = 0;
    for (const flower of expected.flowers) flower.lightReserve = 0;
    assert.deepEqual({ ...otherFields(withoutTreeBranches(projected)), simulationVersion: 6 }, expected);
    assert.equal('legacySize' in current.config, false);
    assert.equal('width' in current.config, false);
    assert.deepEqual(createWorld(config), current, '世界と拡張地形がシードから再現する');
  }
});

test('暮らした旧世界のセル・植物・経路・RNG・履歴を参照も含めて保持する', () => {
  const world = legacyWorld({ seed: '拡張前の暮らし' });
  stepWorld(world, 3400);
  const before = structuredClone(world), references = { ...world };
  for (const tile of world.tiles) Object.freeze(tile);
  assert.equal(expandWorld(world), world);
  assert.deepEqual(oldTiles(world), before.tiles);
  assert.deepEqual(otherFields(world), otherFields(before));
  for (let index = 0; index < before.tiles.length; index++) {
    assert.equal(oldTiles(world)[index], references.tiles[index], '旧セルを再生成しない');
  }
  for (const key of Object.keys(references).filter(key => !['width', 'height', 'tiles'].includes(key))) {
    assert.equal(world[key], references[key], `${key}を作り直さない`);
  }
  assert.equal(world.simulationVersion, 6, '版の変更は呼出元の責務');
});

test('追加草地は固定シードで決まり、植物や過去の通行・雨・材料を補充しない', () => {
  const world = createWorld({ seed: '追加地面', richness: 'lush', climate: 'wet' });
  const additions = world.tiles.filter((_, index) => isAdded(index % world.width, Math.floor(index / world.width)));
  assert.equal(additions.length, 432);
  for (const tile of additions) {
    assert.equal(tile.terrain, 'land');
    for (const key of ['grass', 'moisture', 'fertility']) assert.ok(tile[key] > 0 && tile[key] <= 1);
    for (const key of ['wear', 'visits', 'puddle', 'footprints', 'litter', 'twigs']) assert.equal(tile[key], 0);
    assert.ok(tile.shade >= 0 && tile.shade <= 1, '36は出生形質から既存木の日陰を追加地域にも計算する');
    assert.deepEqual(tile.materialTraits, { leafWidth: .5, branchSpread: .5 });
  }
  for (const objects of [world.trees, world.flowers, world.bushes, world.seeds]) {
    assert.ok(objects.every(point => !isAdded(point.x, point.y)));
  }
  const differentSeed = createWorld({ seed: '別の追加地面', richness: 'lush', climate: 'wet' });
  assert.notDeepEqual(tileAt(differentSeed, 35, 25), tileAt(world, 35, 25));
});

test('追加した全陸地へ寝床から歩け、旧水辺に接する新セルだけが岸になる', () => {
  const world = legacyWorld({ seed: '境界の岸' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false });
  tileAt(world, 31, 8).terrain = 'water';
  tileAt(world, 4, 23).terrain = 'water';
  const before = structuredClone(world.tiles);
  expandWorld(world);
  assert.deepEqual(oldTiles(world), before);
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

test('東南へつながらない旧庭と対応外の寸法は、変更を残さず拡張を止める', () => {
  for (const reason of ['boundary', 'width', 'tile-count']) {
    const world = legacyWorld({ seed: '接続できない庭' });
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

test('拡張前と後で旧地点の雨の蓄積・乾燥・落葉分解が一致する', () => {
  const legacy = legacyWorld({ seed: '旧地点の排水', climate: 'wet' });
  legacy.trees = []; legacy.flowers = []; legacy.bushes = []; legacy.seeds = [];
  legacy.tick = 600;
  for (const tile of legacy.tiles) if (tile.terrain === 'land') {
    Object.assign(tile, { puddle: 0.3, footprints: 0.6, litter: 0.4, twigs: 0.3 });
  }
  const expanded = structuredClone(legacy);
  expandWorld(expanded);
  for (const weather of ['rain', 'sunny']) {
    legacy.weather = expanded.weather = weather;
    for (let update = 0; update < 80; update++) {
      updateGarden(legacy); updateGarden(expanded);
    }
    assert.deepEqual(oldTiles(expanded), legacy.tiles, `${weather}でも旧座標の排水特性を保持`);
    assert.deepEqual(otherFields(expanded), otherFields(legacy));
  }
});

test('旧境界を渡って運んだ実を食べ、追加草地へ残した種が自然に発芽する', () => {
  const world = createWorld({ seed: '草地への種運び', richness: 'lush' });
  world.tick = 600;
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  const start = { x: 31, y: 23 }, target = { x: 35, y: 27 };
  const path = findPath(world, start, target);
  assert.equal(path.length, 8);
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
    for (let y = 0; y < LEGACY_HEIGHT; y++) for (let x = 0; x < LEGACY_WIDTH; x++) {
      const tile = tileAt(world, x, y);
      Object.assign(tile, { terrain: 'land', wear: 1, shade: 0, moisture: 0.52, fertility: 0.9, puddle: 0 });
    }
    const parent = { id: 0, x: kind === 'flower' ? 31 : 29, y: 21, kind: 1,
      phase: 'seed', progress: 1, vitality: 0.9, reserve: 0.8, lightReserve: 0, pollination: 0,
      ...(kind === 'bush' ? { growth: 0.8, shape: 1 } : {}) };
    tileAt(world, parent.x, parent.y).wear = 0;
    world.rngState = 1;
    if (kind === 'flower') {
      world.flowers = [parent]; world.nextFlowerId = 1;
      // 計算40は実際の種が飛んだ後に出生する。境界を越える風向の区間から実更新する。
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
    assert.ok(child && isAdded(child.x, child.y), `${kind}が旧境界を越える`);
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
