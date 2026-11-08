import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, reachableIndices, tileAt } from '../../src/simulation/spatial.js';
import { initializeHydrology, updateHydrology, snowfallFraction, liquidPrecipitation,
  snowGrowthFactor, snowRoofCover, trampleSnow, surfaceWater } from '../../src/simulation/hydrology.js';

function fixture(season = 'spring') {
  const world = createWorld({ seed: '岸と雪の循環', season, terrain: 'waterside' });
  world.simulationVersion = 40;
  initializeHydrology(world);
  world.weather = 'sunny';
  return world;
}

const land = world => world.tiles.filter(tile => tile.terrain === 'land');
const shore = world => world.tiles.filter(tile => tile.terrain === 'land' && tile.shore);
const sum = (tiles, key) => tiles.reduce((total, tile) => total + tile[key], 0);

test('移行用初期化は雪・浅瀬だけをゼロにし既存の地形・水・乱数を保つ（CHECK-97/99）', () => {
  const world = fixture(), before = structuredClone(world);
  world.hydrology.level = 0.7;
  for (const tile of world.tiles) { tile.snow = 0.4; tile.shallow = 0.5; }
  initializeHydrology(world);
  assert.deepEqual(world, before);
  assert.equal(world.hydrology.level, 0);
});

test('冬の冷たい降水を雨と雪に配分し、温かい雨・旧版は従来の液体降水を保つ', () => {
  const winter = fixture('winter');
  winter.tick = 0; winter.weather = 'rain';
  assert.equal(snowfallFraction(winter), 1);
  assert.equal(liquidPrecipitation(winter), 0);
  updateHydrology(winter);
  assert.ok(sum(land(winter), 'snow') > 0);
  assert.equal(winter.hydrology.level, 0, '雪を同時に池の雨へ加えない');
  for (const season of ['spring', 'summer']) {
    const warm = fixture(season); warm.weather = 'rain';
    assert.equal(snowfallFraction(warm), 0);
    updateHydrology(warm);
    assert.equal(sum(land(warm), 'snow'), 0);
    assert.ok(warm.hydrology.level > 0);
  }
  winter.simulationVersion = 39;
  assert.equal(snowfallFraction(winter), 0);
  const old = structuredClone(winter);
  updateHydrology(winter);
  assert.deepEqual(winter, old, '旧計算の世界を新水理で更新しない');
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
  assert.equal(world.rngState, rng, '水位・敷居・融雪のために世界乱数を消費しない');
});

test('日なたから融け、同じ積雪量の日陰が遅れて土へ還り、雪以上の水を生成しない', () => {
  const world = fixture(), open = land(world)[0], shaded = land(world)[1];
  for (const tile of [open, shaded]) Object.assign(tile, { snow: 0.5, moisture: 0.1, puddle: 0, shade: 0, shore: false });
  shaded.shade = 1; world.tick = 600;
  const old = [open, shaded].map(tile => ({ snow: tile.snow, water: tile.moisture + tile.puddle }));
  updateHydrology(world);
  assert.ok(open.snow < shaded.snow && shaded.snow < 0.5);
  for (const [i, tile] of [open, shaded].entries()) {
    const thaw = old[i].snow - tile.snow;
    assert.ok(Math.abs(tile.moisture + tile.puddle - old[i].water - thaw * 0.9) < 1e-12,
      '融雪の9割を局所へ、残る1割だけを池の流域へ分配する');
  }
  for (let i = 0; i < 200; i++) updateHydrology(world);
  assert.equal(open.snow, 0); assert.equal(shaded.snow, 0);
  const dry = structuredClone([open, shaded]);
  updateHydrology(world);
  assert.deepEqual([open, shaded], dry, '融け切った雪から繰り返し水を作らない');
});

test('実材料の屋根の下だけ積雪が減り、踏雪と新雪が同じ場所に跡を残し覆う', () => {
  const world = fixture('winter'); world.tick = 1800; world.weather = 'rain';
  const center = tileAt(world, world.nest.x, world.nest.y);
  const remote = tileAt(world, world.nest.x - 2, world.nest.y);
  center.shade = remote.shade = 0;
  world.nest.furnishings.roof = 0.48; world.nest.furnishings.frame = 0.24;
  assert.equal(snowRoofCover(world, world.nest.x, world.nest.y), 0.6);
  assert.equal(snowRoofCover(world, world.nest.x - 2, world.nest.y), 0);
  for (let i = 0; i < 20; i++) updateHydrology(world);
  assert.ok(center.snow < remote.snow && center.snow > 0);
  const snow = remote.snow;
  trampleSnow(world, remote);
  assert.ok(remote.footprints > 0);
  assert.equal(remote.snow, snow, '足跡で積雪を無償に消さない');
  const print = remote.footprints;
  updateHydrology(world);
  assert.ok(remote.footprints < print, '後から降った雪が足跡を覆う');
  assert.equal(snowGrowthFactor({ snow: 0 }), 1);
  assert.equal(snowGrowthFactor({ snow: 0.8 }), 0);
});

test('浅瀬を避ける経路を選べるが、必須の浅瀬や雪道も通れ、保存済み経路は変えない', () => {
  const world = { simulationVersion: 40, width: 9, height: 5, config: { personality: 'balanced' },
    tiles: Array.from({ length: 45 }, () => ({ terrain: 'water', grass: 0, wear: 0, puddle: 0, shallow: 0, snow: 0, footprints: 0 })) };
  const start = { x: 1, y: 2 }, goal = { x: 7, y: 2 };
  for (let x = 1; x <= 7; x++) for (const y of [1, 2]) tileAt(world, x, y).terrain = 'land';
  const dry = findPath(world, start, goal);
  for (let x = 2; x <= 7; x++) tileAt(world, x, 2).shallow = 1;
  const before = structuredClone(world), wet = findPath(world, start, goal);
  assert.ok(wet.length > dry.length && wet.some(point => point.y === 1));
  assert.deepEqual(world, before);
  assert.deepEqual(wet.at(-1), goal);
  for (let x = 1; x <= 7; x++) tileAt(world, x, 1).terrain = 'water';
  for (let x = 1; x <= 7; x++) tileAt(world, x, 2).snow = 1;
  assert.deepEqual(findPath(world, start, goal), dry);
  assert.equal(surfaceWater({ puddle: 0.3, shallow: 0.7 }), 0.7, '同じ地表の水を二重加算しない');
});

test('自然な冬の固定tickで積雪し、途中複製から水・雪・世界が同じ未来になる', () => {
  const world = fixture('winter');
  // 最初の降水を指定する以外は通常の天候更新と生活で進める。
  world.weather = 'rain';
  stepWorld(world, 380);
  assert.ok(sum(land(world), 'snow') > 0);
  const resumed = JSON.parse(JSON.stringify(world));
  stepWorld(world, 1000); stepWorld(resumed, 1000);
  assert.deepEqual(resumed, world);
  for (const tile of world.tiles) for (const key of ['snow', 'shallow']) {
    assert.ok(Number.isFinite(tile[key]) && tile[key] >= 0 && tile[key] <= 1);
  }
});
