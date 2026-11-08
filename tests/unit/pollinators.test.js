import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { initializePollinators, updatePollinators, butterfliesActive,
  BUTTERFLY_SPEED, POLLINATION_TICKS } from '../../src/simulation/pollinators.js';
import { initializeDispersal, releaseFlowerSeeds } from '../../src/simulation/dispersal.js';

function meadow() {
  const world = createWorld({ seed: '花を巡る蝶', season: 'spring' });
  world.simulationVersion = 40; world.weather = 'sunny'; world.tick = 600;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', snow: 0 });
  world.flowers = [0, 1].map(id => ({ id, x: 10 + id * 4, y: 10, kind: 1,
    phase: 'bloom', progress: 0.1, vitality: 0.8, reserve: 0.7, lightReserve: 0 }));
  world.nextFlowerId = 2;
  initializeDispersal(world, { overwrite: true });
  initializePollinators(world, { overwrite: true });
  world.butterflies = [world.butterflies[0]];
  return world;
}

test('旧40: 到着後の実滞在だけで受粉し、花から離れている移動では加算しない', () => {
  const world = meadow();
  const butterfly = world.butterflies[0], flower = world.flowers[0];
  butterfly.x = 8;
  for (let tick = 0; tick < 30; tick++) {
    const before = { x: butterfly.x, y: butterfly.y };
    updatePollinators(world);
    assert.ok(Math.hypot(butterfly.x - before.x, butterfly.y - before.y) <= BUTTERFLY_SPEED + 1e-12);
    assert.equal(flower.pollination, 0);
  }
  for (let tick = 0; tick < 100 && butterfly.x !== flower.x; tick++) updatePollinators(world);
  assert.equal(butterfly.x, flower.x);
  for (let tick = 0; tick < POLLINATION_TICKS - 1; tick++) updatePollinators(world);
  assert.equal(flower.pollination, 0);
  updatePollinators(world);
  assert.equal(flower.pollination, 0.34);
  assert.equal(world.stats.butterflyVisits, 1);
  assert.equal(butterfly.lastFlowerId, flower.id);
  updatePollinators(world);
  assert.equal(butterfly.targetFlowerId, world.flowers[1].id);
});

test('旧40: 雨・曇り・夜・寒さでは受粉せず、途中対象の消失も位置を飛ばさず再選択する', () => {
  for (const change of [world => { world.weather = 'rain'; }, world => { world.weather = 'cloudy'; },
    world => { world.tick = 1800; }, world => { world.config.season = 'winter'; world.tick = 600; }]) {
    const world = meadow(); change(world);
    assert.equal(butterfliesActive(world), false);
    const before = { x: world.butterflies[0].x, y: world.butterflies[0].y };
    for (let tick = 0; tick < 100; tick++) updatePollinators(world);
    assert.equal(world.stats.butterflyVisits, 0);
    assert.equal(world.butterflies[0].x, before.x);
    assert.equal(world.butterflies[0].y, before.y);
  }
  const world = meadow();
  world.butterflies[0].x = 7;
  updatePollinators(world);
  const previous = { ...world.butterflies[0] };
  world.flowers.shift();
  updatePollinators(world);
  assert.equal(world.butterflies[0].targetFlowerId, 1);
  assert.ok(Math.hypot(world.butterflies[0].x - previous.x, world.butterflies[0].y - previous.y) <= BUTTERFLY_SPEED + 1e-12);
  assert.equal(world.stats.butterflyVisits, 0);
});

test('旧40: 訪花の効果は一種房の上限内で、受粉しない花も種を作れる', () => {
  const world = meadow(); world.flowers.length = 1;
  for (let tick = 0; tick < 400; tick++) updatePollinators(world);
  assert.equal(world.flowers[0].pollination, 1);
  world.flowers[0].phase = 'seed';
  assert.equal(releaseFlowerSeeds(world, world.flowers[0]), 3);
  assert.equal(world.flowers[0].pollination, 0);
  assert.equal(releaseFlowerSeeds(world, world.flowers[0]), 2);
});

test('旧40: 飛行と滞在途中の再開は一致し、初期化や描画用活動判定は乱数を進めない', () => {
  const world = meadow();
  world.butterflies[0].x = 8;
  const rng = world.rngState;
  for (let tick = 0; tick < 25; tick++) updatePollinators(world);
  const restored = JSON.parse(JSON.stringify(world));
  for (let tick = 0; tick < 250; tick++) { updatePollinators(world); updatePollinators(restored); }
  assert.deepEqual(restored, world);
  assert.equal(world.rngState, rng);
  const before = structuredClone(world);
  initializePollinators(world);
  butterfliesActive(world);
  assert.deepEqual(world, before);
});
