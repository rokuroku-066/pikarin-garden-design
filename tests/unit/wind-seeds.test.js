import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { flowerSiteQuality, updateFlowers } from '../../src/simulation/ecology.js';
import { initializeDispersal, windAt, seedDrift, releaseFlowerSeeds, updateFlowerSeeds,
  MAX_FLOWER_SEEDS, FLOWER_SEED_LIFETIME } from '../../src/simulation/dispersal.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';
import { MAX_FLOWERS } from '../../src/core/config.js';

const spring = { temperature: 17, growthFactor: 1 };
function nursery() {
  const world = createWorld({ seed: '風に乗る種', season: 'spring' });
  world.trees = []; world.bushes = [];
  for (const tile of world.tiles) Object.assign(tile, {
    terrain: 'land', moisture: 0.52, fertility: 0.9, wear: 0, shade: 0, puddle: 0, shallow: 0,
  });
  world.flowers = [{ id: 0, x: 12, y: 12, kind: 1, phase: 'seed', progress: 0.99999,
    vitality: 0.8, reserve: 0.6, lightReserve: 0, heritage: neutralHeritage() }];
  world.nextFlowerId = 1;
  initializeDispersal(world);
  return world;
}

test('風の初期化は種や受粉を空にし、植物の配置と乱数を保つ', () => {
  const world = nursery();
  const before = structuredClone(world);
  world.flowerSeeds = [{ id: 0 }];
  world.nextFlowerSeedId = 1;
  world.flowers[0].pollination = 1;
  initializeDispersal(world);
  assert.equal(world.rngState, before.rngState);
  assert.deepEqual(world, before);
});

test('実際の種房完了でだけ有限な飛行種が生まれ、即時の新株や繰り返し供給をしない', () => {
  const world = nursery();
  const source = world.flowers[0];
  updateFlowers(world, 1, spring);
  assert.equal(world.flowers.length, 1);
  assert.equal(source.phase, 'dormant');
  assert.equal(world.flowerSeeds.length, 2);
  assert.equal(world.stats.windSeedsReleased, 2);
  assert.equal(world.stats.flowersSeeded, 0);
  assert.ok(world.flowerSeeds.every(seed => seed.age === 0 && seed.flight > 0));
  assert.ok(source.reserve < 0.6);
  const sources = structuredClone(world.flowerSeeds);
  updateFlowers(world, 1, spring);
  assert.equal(world.stats.windSeedsReleased, 2);
  assert.ok(world.flowerSeeds.every((seed, index) => seed.age > sources[index].age));
  assert.equal(releaseFlowerSeeds(world, source), 0);
});

test('受粉による増加も種の上限と根の蓄えを超えず、由来は出生時に一度だけ継承する', () => {
  const world = nursery();
  const parent = world.flowers[0];
  parent.pollination = 1;
  assert.equal(releaseFlowerSeeds(world, parent), 3);
  const stock = world.progress.seeds.filter(item => item.representative && item.heritage.family === parent.heritage.family);
  assert.equal(stock.length, 1);
  assert.equal(parent.reserve, 0.6 - 0.008 - 0.024, '系統に残す一粒も蓄えから支払う');
  assert.equal(parent.pollination, 0);
  assert.ok(world.flowerSeeds.every(seed => seed.heritage.generation === 1));
  parent.reserve = 0.007;
  assert.equal(releaseFlowerSeeds(world, parent), 0);
  parent.reserve = 1;
  while (world.flowerSeeds.length < MAX_FLOWER_SEEDS) releaseFlowerSeeds(world, parent);
  const before = structuredClone(world);
  assert.equal(releaseFlowerSeeds(world, parent), 0);
  assert.deepEqual(world, before);
});

test('風下へ移り、風上の木立で弱まる。水面と地図外へ失った種は補充しない', () => {
  const world = nursery();
  releaseFlowerSeeds(world, world.flowers[0]);
  const wind = windAt(world, world.flowers[0]);
  const shielded = structuredClone(world);
  shielded.trees = [{ x: 12 - wind.dx, y: 12 - wind.dy, growth: 1, vitality: 1 }];
  assert.ok(windAt(shielded, shielded.flowers[0]).strength < wind.strength);
  updateFlowerSeeds(world, flowerSiteQuality, spring);
  const seed = world.flowerSeeds[0];
  assert.ok((seed.x - 12) * wind.dx + (seed.y - 12) * wind.dy > 0);
  const lost = nursery();
  lost.flowerSeeds = [{ id: 0, x: 8, y: 8, kind: 1, age: 240, flight: 0 }];
  tileAt(lost, 8, 8).terrain = 'water';
  assert.equal(updateFlowerSeeds(lost, flowerSiteQuality, spring).length, 0);
  assert.equal(lost.flowerSeeds.length, 0);
  lost.flowerSeeds = [{ id: 1, x: wind.dx > 0 ? lost.width - 1 : 0,
    y: wind.dy > 0 ? lost.height - 1 : 0, kind: 1, age: 0, flight: 200 }];
  updateFlowerSeeds(lost, flowerSiteQuality, spring);
  assert.equal(lost.flowerSeeds.length, 0);
});

test('着地した種は浅瀬の後退を待ち、定着時に種を消費して由来を維持する', () => {
  const world = nursery();
  const heritage = { ...neutralHeritage(), family: 88, generation: 3 };
  world.flowerSeeds = [{ id: 0, x: 8, y: 8, kind: 1, age: 240, flight: 0, heritage }];
  const tile = tileAt(world, 8, 8);
  tile.shallow = 0.5;
  assert.deepEqual(updateFlowerSeeds(world, flowerSiteQuality, spring), []);
  tile.shallow = 0;
  const rng = world.rngState;
  const born = updateFlowerSeeds(world, flowerSiteQuality, spring);
  assert.equal(born.length, 1);
  assert.deepEqual(born[0].heritage, heritage);
  assert.notEqual(born[0].heritage, heritage);
  assert.equal(born[0].pollination, 0);
  assert.equal(world.rngState, rng);
  assert.equal(world.flowerSeeds.length, 0);
  assert.equal(world.stats.flowersSeeded, 1);
});

test('通り道を渡る綿毛は草と水が少なく高く飛ぶ間ほど風に乗る。以前の庭は同じ風で進む', () => {
  const world = nursery();
  world.progress.wind = 0;
  releaseFlowerSeeds(world, world.flowers[0]);
  const seed = world.flowerSeeds[0], tile = tileAt(world, seed.x, seed.y);
  const original = windAt(world, seed, 0).strength;
  const rng = world.rngState;
  tile.grass = 0;
  for (const simulationVersion of [51, 52, 53]) {
    const legacy = { ...world, simulationVersion };
    assert.deepEqual(seedDrift(legacy, seed), { dx: original, dy: -.075, shelter: 0 });
  }
  const drift = seedDrift(world, seed);
  assert.ok(drift.dx > original);
  assert.equal(drift.dy, -.075);
  const tall = { ...seed, heritage: { ...seed.heritage, height: 1 } };
  assert.ok(seedDrift(world, tall).dx > seedDrift(world, { ...seed, heritage: { height: 0 } }).dx);
  assert.ok(seedDrift(world, { ...seed, flight: 20 }).dx < drift.dx);
  for (const effect of ['puddle', 'grass']) {
    tile[effect] = .5;
    assert.ok(seedDrift(world, seed).dx < drift.dx && seedDrift(world, seed).dx > original);
    tile[effect] = 1;
    assert.equal(seedDrift(world, seed).dx, original);
    tile[effect] = 0;
  }
  tile.terrain = 'water';
  assert.equal(seedDrift(world, seed).dx, original);
  tile.terrain = 'land';
  updateFlowerSeeds(world, flowerSiteQuality, spring);
  assert.deepEqual([seed.x, seed.y], [12 + drift.dx, 12 + drift.dy]);
  assert.equal(world.rngState, rng);
});

test('株上限と同地点競合を守り、満席で待った種も期限で消える', () => {
  const world = nursery();
  world.flowers = Array.from({ length: MAX_FLOWERS - 1 }, (_, id) => ({ id, x: id % 30, y: Math.floor(id / 30) }));
  world.flowerSeeds = [0, 1].map(id => ({ id, x: 8, y: 8, kind: 1, age: 240, flight: 0 }));
  const born = updateFlowerSeeds(world, flowerSiteQuality, spring);
  assert.equal(born.length, 1);
  assert.equal(world.flowerSeeds.length, 1);
  world.flowers.push(...born);
  world.flowerSeeds[0].age = FLOWER_SEED_LIFETIME - 20;
  assert.deepEqual(updateFlowerSeeds(world, flowerSiteQuality, spring), []);
  assert.equal(world.flowerSeeds.length, 0);
});

test('飛行途中からの再開は同じ種・新株・乱数になる', () => {
  const world = nursery();
  releaseFlowerSeeds(world, world.flowers[0]);
  updateFlowerSeeds(world, flowerSiteQuality, spring);
  const restored = JSON.parse(JSON.stringify(world));
  for (let step = 0; step < 40; step++) {
    world.tick += 20; restored.tick += 20;
    world.flowers.push(...updateFlowerSeeds(world, flowerSiteQuality, spring));
    restored.flowers.push(...updateFlowerSeeds(restored, flowerSiteQuality, spring));
  }
  assert.deepEqual(restored, world);
});
