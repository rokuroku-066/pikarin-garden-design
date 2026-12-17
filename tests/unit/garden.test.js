import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { initializeGarden, updateFlowers as updateFlowersRaw, updateGarden, updateNestComfort } from '../../src/simulation/ecology.js';
import { seasonInfo, daylight } from '../../src/simulation/time.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { DAYS_PER_SEASON, MAX_FLOWERS, FLOWER_LIGHT_CAPACITY, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';

// 各既存シナリオの実更新後に、未初期化の受取光がNaNになっていないことも確認する。
function updateFlowers(world, ...args) {
  updateFlowersRaw(world, ...args);
  assert.ok(world.flowers.every(flower => Number.isFinite(flower.lightReserve)
    && flower.lightReserve >= 0 && flower.lightReserve <= FLOWER_LIGHT_CAPACITY), '全実在株の受取光は有限で上限内');
}

const at = (world, point) => world.tiles[point.y * world.width + point.x];

function flowerWorld() {
  const world = createWorld({ seed: '花の条件' });
  const flower = world.flowers.find(item => item.kind === 0);
  world.flowers = [{ ...flower, phase: 'bud', progress: 0.8, vitality: 0.75 }];
  // 一定の日照で土壌だけを比較するため、開花時間帯を固定する。
  world.flowers[0].heritage.bloomTime = 'any';
  world.nextFlowerId = flower.id + 1;
  Object.assign(at(world, flower), { moisture: 0.55, fertility: 0.8, shade: 0, wear: 0, puddle: 0 });
  return world;
}

test('庭の初期化は新項目だけを補い、乱数・tick・旧履歴を維持し再実行も不変', () => {
  const original = createWorld({ seed: '移行の地形' });
  stepWorld(original, 61);
  delete original.config.season;
  delete original.flowers;
  delete original.nextFlowerId;
  for (const tile of original.tiles) {
    for (const key of ['puddle', 'footprints', 'litter', 'twigs']) delete tile[key];
  }
  for (const key of ['leaves', 'twigs', 'comfort', 'repairs']) delete original.nest[key];
  for (const key of ['materialKind', 'inspectKind', 'lastLeisureTick', 'lastBuildTick', 'wetness']) delete original.character[key];
  for (const key of ['flowersBloomed', 'flowersSeeded', 'flowersWithered', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes']) delete original.stats[key];
  const before = structuredClone(original);
  const migrated = initializeGarden(structuredClone(original));
  assert.equal(migrated.rngState, before.rngState);
  assert.equal(migrated.tick, before.tick);
  assert.deepEqual(migrated.trees, before.trees);
  assert.deepEqual(migrated.seeds, before.seeds);
  assert.deepEqual(migrated.diary, before.diary);
  assert.deepEqual(migrated.character.path, before.character.path);
  for (let index = 0; index < before.tiles.length; index += 1) {
    for (const [key, value] of Object.entries(before.tiles[index])) assert.deepEqual(migrated.tiles[index][key], value);
  }
  assert.equal(migrated.config.season, 'spring');
  assert.ok(migrated.flowers.length >= 16);
  assert.ok(new Set(migrated.flowers.map(flower => flower.phase)).size >= 3);
  assert.deepEqual(initializeGarden(structuredClone(original)), migrated);
  assert.deepEqual(initializeGarden(structuredClone(migrated)), migrated);
});

test('花は水・日照・踏圧に応じて育ち、実際の開花だけを記録する', () => {
  const good = flowerWorld();
  const dark = structuredClone(good);
  const dry = structuredClone(good);
  const trampled = structuredClone(good);
  at(dry, dry.flowers[0]).moisture = 0;
  at(trampled, trampled.flowers[0]).wear = 1;
  for (let i = 0; i < 80; i += 1) {
    updateFlowers(good, 1);
    updateFlowers(dark, 0);
    updateFlowers(dry, 1);
    updateFlowers(trampled, 1);
  }
  assert.equal(good.stats.flowersBloomed, 1);
  assert.equal(good.diary.filter(entry => entry.type === 'flower').length, 1);
  assert.equal(dark.stats.flowersBloomed, 0);
  assert.equal(dry.stats.flowersBloomed, 0);
  assert.equal(trampled.stats.flowersBloomed, 0);
  assert.equal(trampled.flowers[0].phase, 'dormant');
});

test('休眠した花は適地で回復し、同じ株のIDから次の成長を始める', () => {
  const world = flowerWorld();
  const flower = world.flowers[0];
  at(world, flower).moisture = 0.34;
  Object.assign(flower, { phase: 'dormant', progress: 0, vitality: 0.1 });
  const id = flower.id;
  for (let i = 0; i < 220 && flower.phase === 'dormant'; i += 1) updateFlowers(world, 1);
  assert.ok(flower.vitality > 0.5);
  assert.notEqual(flower.phase, 'dormant');
  assert.equal(flower.id, id);
});

test('乾燥型の花は痩せた土と部分的な木陰でも回復し、冬の休眠が回復の蓄積を消さない', () => {
  const world = flowerWorld();
  const flower = world.flowers[0];
  Object.assign(flower, { kind: 0, phase: 'dormant', progress: 0.6, vitality: 0.18 });
  Object.assign(at(world, flower), { moisture: 0.23, fertility: 0.35, shade: 0.45, wear: 0 });
  const spring = seasonInfo(world);
  const winter = seasonInfo(createWorld({ season: 'winter' }));
  for (let i = 0; i < 120; i += 1) updateFlowers(world, 0, winter);
  assert.equal(flower.progress, 0.6, '寒さだけでは回復に使った蓄積を失わない');
  for (let i = 0; i < 500; i += 1) updateFlowers(world, 1, spring);
  assert.ok(world.stats.flowersBloomed > 0, '乾燥と木陰が続いても耐乾燥の株は回復して開花する');
  const harmed = flowerWorld();
  Object.assign(harmed.flowers[0], { phase: 'dormant', progress: 0.6 });
  at(harmed, harmed.flowers[0]).wear = 1;
  for (let i = 0; i < 120; i += 1) updateFlowers(harmed, 1, spring);
  assert.ok(harmed.flowers[0].progress < 0.6, '実際に強い踏圧を受ける土地では蓄積が弱まる');
});

// 旧39の即時散種は移行前の契約として保持。現行の飛行/着地/上限はwind-seedsで検査する。
test('旧39の花の種は隣接陸地へ一度だけ増え、株の上限と一セル一株を守る', () => {
  const world = flowerWorld();
  world.simulationVersion = 39;
  const flower = world.flowers[0];
  Object.assign(flower, { phase: 'seed', progress: 0.9999 });
  for (const tile of world.tiles) if (tile.terrain === 'land') {
    Object.assign(tile, { moisture: 0.55, fertility: 0.8, shade: 0, wear: 0, puddle: 0 });
  }
  updateFlowers(world, 1);
  assert.equal(world.flowers.length, 2);
  assert.equal(world.stats.flowersSeeded, 1);
  assert.equal(flower.phase, 'dormant');
  const child = world.flowers[1];
  assert.equal(child.phase, 'sprout');
  assert.notEqual(child.id, flower.id);
  assert.equal(at(world, child).terrain, 'land');
  assert.ok(Math.abs(child.x - flower.x) <= 3 && Math.abs(child.y - flower.y) <= 3);
  updateFlowers(world, 1);
  assert.equal(world.stats.flowersSeeded, 1);
  for (let index = 0; world.flowers.length < MAX_FLOWERS; index += 1) {
    const tile = world.tiles[index];
    const x = index % world.width;
    const y = Math.floor(index / world.width);
    if (tile.terrain !== 'land' || world.flowers.some(item => item.x === x && item.y === y)) continue;
    world.flowers.push({ lightReserve: 0, id: world.nextFlowerId++, x, y, kind: 0, phase: 'seed', progress: 0.9999, vitality: 1, reserve: 0.65 });
  }
  updateFlowers(world, 1);
  assert.equal(world.flowers.length, MAX_FLOWERS);
  assert.equal(new Set(world.flowers.map(item => item.y * world.width + item.x)).size, MAX_FLOWERS);
  assert.equal(new Set(world.flowers.map(item => item.id)).size, MAX_FLOWERS);
});

test('雨は排水差のある水たまりを残し、晴天では水と足跡が消える', () => {
  const world = createWorld({ seed: '雨上がり' });
  const tile = at(world, world.nest);
  world.weather = 'rain';
  for (let i = 0; i < 80; i += 1) updateGarden(world);
  assert.ok(tile.puddle > 0.1);
  const levels = new Set(world.tiles.filter(item => item.terrain === 'land').map(item => item.puddle.toFixed(3)));
  assert.ok(levels.size > 10, '排水差があり全セル同じ水量にはならない');
  const terrain = world.tiles.map(item => item.terrain);
  tile.footprints = 1;
  world.weather = 'sunny';
  world.tick = 600;
  for (let i = 0; i < 400; i += 1) updateGarden(world);
  assert.equal(tile.puddle, 0);
  assert.equal(tile.footprints, 0);
  assert.deepEqual(world.tiles.map(item => item.terrain), terrain);
});

test('葉は土へ還元し小枝は供給され、寝床の材料は雨で減る', () => {
  const world = createWorld({ seed: '寝床の材料', season: 'autumn' });
  const root = at(world, world.trees[0]);
  root.litter = 0;
  root.twigs = 0;
  world.nest.leaves = 0.8;
  world.nest.twigs = 0.8;
  updateNestComfort(world);
  const comfort = world.nest.comfort;
  world.weather = 'rain';
  for (let i = 0; i < 80; i += 1) updateGarden(world);
  assert.equal(root.litter, 0);
  assert.ok(root.twigs > 0);
  assert.ok(world.nest.leaves < 0.8 && world.nest.twigs < 0.8);
  assert.ok(world.nest.comfort < comfort);
  world.trees = [];
  const litter = root.litter;
  const fertility = root.fertility;
  for (let i = 0; i < 80; i += 1) updateGarden(world);
  assert.equal(root.litter, litter);
  assert.ok(root.fertility >= fertility);
});

test('開始季節と6日境界を連続係数で扱い、24日で一巡して旧状態を維持する', () => {
  for (let index = 0; index < SEASONS.length; index += 1) {
    const world = createWorld({ season: SEASONS[index] });
    assert.equal(seasonInfo(world).key, SEASONS[index]);
    world.tick = TICKS_PER_DAY * DAYS_PER_SEASON - 1;
    const before = seasonInfo(world);
    const trees = structuredClone(world.trees);
    const diary = structuredClone(world.diary);
    world.tick += 1;
    const after = seasonInfo(world);
    assert.equal(after.key, SEASONS[(index + 1) % 4]);
    for (const key of ['temperature', 'growthFactor', 'rainFactor', 'foliage', 'dayLength']) {
      assert.ok(Math.abs(before[key] - after[key]) < 0.00001, key);
    }
    assert.deepEqual(world.trees, trees);
    assert.deepEqual(world.diary, diary);
    world.tick = TICKS_PER_DAY * DAYS_PER_SEASON * 4;
    assert.equal(seasonInfo(world).key, SEASONS[index]);
    assert.equal(seasonInfo(world).year, 2);
  }
});

test('冬にも晴れた日中の果実供給を保ち、短い日照が夏との差になる', () => {
  const winter = createWorld({ seed: '冬の食事', season: 'winter' });
  winter.tick = 600;
  const tree = winter.trees[0];
  tree.fruit = 0;
  updateEnvironment(winter);
  assert.ok(tree.fruit > 0);
  const summer = createWorld({ seed: '冬の食事', season: 'summer' });
  summer.tick = winter.tick = 0;
  assert.ok(daylight(summer) > daylight(winter));
});
