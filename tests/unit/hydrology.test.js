import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, reachableIndices, tileAt } from '../../src/simulation/spatial.js';
import { initializeHydrology, updateHydrology, surfaceWater } from '../../src/simulation/hydrology.js';

function fixture(season = 'spring') {
  const world = createWorld({ seed: '雨と岸の循環', season, terrain: 'waterside' });
  initializeHydrology(world);
  world.weather = 'sunny';
  return world;
}

const land = world => world.tiles.filter(tile => tile.terrain === 'land');
const shore = world => world.tiles.filter(tile => tile.terrain === 'land' && tile.shore);
const sum = (tiles, key) => tiles.reduce((total, tile) => total + tile[key], 0);

test('初期化は水位・浅瀬だけをゼロにし既存の地形・水・乱数を保つ（CHECK-97/104）', () => {
  const world = fixture(), before = structuredClone(world);
  world.hydrology.level = 0.7;
  for (const tile of world.tiles) tile.shallow = 0.5;
  initializeHydrology(world);
  assert.deepEqual(world, before);
  assert.equal(world.hydrology.level, 0);
});

test('CHECK-104: 冬を含む四季の降水は全量の雨となり、雪項目を生成しない', () => {
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const world = fixture(season);
    world.tick = 1800; world.weather = 'rain';
    const before = world.hydrology.level;
    updateHydrology(world);
    assert.equal(world.hydrology.level - before, 0.008 - 0.0012);
    assert.ok(world.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
  }
  const old = fixture('winter'); old.simulationVersion = 39;
  const before = structuredClone(old);
  updateHydrology(old);
  assert.deepEqual(old, before, '旧39の世界を新水理で更新しない');
});

test('長雨で水際だけが広がり、乾燥で退き、地形と全資源への到達可能性を維持する', () => {
  const world = fixture(), rng = world.rngState;
  const terrain = world.tiles.map(tile => tile.terrain), reachable = reachableIndices(world, world.nest);
  const oldWater = structuredClone(world.tiles.filter(tile => tile.terrain === 'water'));
  world.weather = 'rain';
  for (let i = 0; i < 240; i++) updateHydrology(world);
  assert.ok(world.hydrology.level > 0.8);
  assert.ok(shore(world).some(tile => tile.shallow > 0.7));
  assert.ok(land(world).filter(tile => !tile.shore).every(tile => tile.shallow === 0));
  assert.deepEqual(reachableIndices(world, world.nest), reachable);
  assert.deepEqual(world.tiles.map(tile => tile.terrain), terrain);
  assert.deepEqual(world.tiles.filter(tile => tile.terrain === 'water'), oldWater);
  const wet = sum(shore(world), 'shallow');
  world.weather = 'sunny'; world.tick = 600;
  for (let i = 0; i < 700; i++) updateHydrology(world);
  assert.equal(world.hydrology.level, 0);
  assert.equal(sum(shore(world), 'shallow'), 0);
  assert.ok(wet > 0);
  assert.equal(world.rngState, rng, '水位・敷居のために世界乱数を消費しない');
});

test('CHECK-104: 水理更新は陸の水たまりと足跡へ架空の水や降水の上書きを加えない', () => {
  const world = fixture('winter'); world.weather = 'rain'; world.tick = 1800;
  const center = tileAt(world, world.nest.x, world.nest.y);
  center.shore = false;
  Object.assign(center, { shallow: 0, moisture: .3, puddle: .2, footprints: .7 });
  const before = structuredClone(center);
  for (let i = 0; i < 20; i++) updateHydrology(world);
  assert.deepEqual(center, before);
  assert.ok(world.hydrology.level > 0, '降雨は池水位へ反映する');
});

test('浅瀬を避ける経路を選べるが、必須の浅瀬も通れ、保存済み経路は変えない', () => {
  const world = { simulationVersion: 40, width: 9, height: 5, config: { personality: 'balanced' },
    tiles: Array.from({ length: 45 }, () => ({ terrain: 'water', grass: 0, wear: 0, puddle: 0, shallow: 0, footprints: 0 })) };
  const start = { x: 1, y: 2 }, goal = { x: 7, y: 2 };
  for (let x = 1; x <= 7; x++) for (const y of [1, 2]) tileAt(world, x, y).terrain = 'land';
  const dry = findPath(world, start, goal);
  for (let x = 2; x <= 7; x++) tileAt(world, x, 2).shallow = 1;
  const before = structuredClone(world), wet = findPath(world, start, goal);
  assert.ok(wet.length > dry.length && wet.some(point => point.y === 1));
  assert.deepEqual(world, before);
  assert.deepEqual(wet.at(-1), goal);
  for (let x = 1; x <= 7; x++) tileAt(world, x, 1).terrain = 'water';
  assert.deepEqual(findPath(world, start, goal), dry);
  assert.equal(surfaceWater({ puddle: 0.3, shallow: 0.7 }), 0.7, '同じ地表の水を二重加算しない');
});

test('CHECK-104: 冬の固定tickでも雪を作らず、途中複製から水・世界が同じ未来になる', () => {
  const world = fixture('winter');
  // 最初の降水を指定する以外は通常の天候更新と生活で進める。
  world.weather = 'rain';
  stepWorld(world, 380);
  assert.ok(world.hydrology.level > 0);
  assert.ok(land(world).some(tile => tile.puddle > 0));
  assert.ok(world.tiles.every(tile => !Object.hasOwn(tile, 'snow')));
  const resumed = JSON.parse(JSON.stringify(world));
  stepWorld(world, 1000); stepWorld(resumed, 1000);
  assert.deepEqual(resumed, world);
  for (const tile of world.tiles) {
    assert.ok(!Object.hasOwn(tile, 'snow'));
    assert.ok(Number.isFinite(tile.shallow) && tile.shallow >= 0 && tile.shallow <= 1);
  }
});

test('CHECK-104: 廃止した雪の値を渡しても通常の世界更新と同じ結果になる', () => {
  for (const season of ['spring', 'winter']) {
    const world = fixture(season);
    const obsolete = structuredClone(world);
    for (const tile of obsolete.tiles) tile.snow = .9;
    stepWorld(world, 500); stepWorld(obsolete, 500);
    for (const tile of obsolete.tiles) delete tile.snow;
    assert.deepEqual(obsolete, world, season);
  }
});
