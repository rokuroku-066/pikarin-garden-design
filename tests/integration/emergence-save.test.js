import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { releaseFlowerSeeds } from '../../src/simulation/dispersal.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';

import { memoryStorage } from '../support/memory-storage.js';

function activeWorld() {
  const world = createWorld({ seed: '風と冬の雨の途中再開', season: 'winter', terrain: 'waterside' });
  world.tick = 601;
  const flower = world.flowers[0];
  flower.phase = 'bloom'; flower.pollination = .7;
  world.butterflyTraffic = { nextArrivalTick: world.tick + 500, nextId: 2 };
  world.butterflies = [
    { id: 0, x: flower.x, y: flower.y, targetFlowerId: flower.id, lastFlowerId: null,
      visitTicks: 39, phase: 'flower', remainingTicks: 600, roamTicks: 0, destination: null },
    { id: 1, x: world.nest.x, y: world.nest.y, targetFlowerId: null, lastFlowerId: null,
      visitTicks: 0, phase: 'wander', remainingTicks: 600, roamTicks: 80,
      destination: { x: flower.x, y: flower.y } },
  ];
  const seedParent = world.flowers[1]; seedParent.phase = 'seed';
  releaseFlowerSeeds(world, seedParent);
  assert(world.flowerSeeds.length > 0);
  world.hydrology.level = .6;
  for (const tile of world.tiles) if (tile.terrain === 'land') {
    if (tile.shore) tile.shallow = .4;
  }
  return world;
}

test('CHECK-100/105: 飛行種/着地種/蝶の到着直前/冬の雨と浅瀬を実保存し、固定tickの未来が一致する', () => {
  for (const elapsed of [0, 39, 240, 1200]) {
    const world = activeWorld(); stepWorld(world, elapsed);
    const storage = memoryStorage(); assert.deepEqual(saveWorld(world, storage), { ok: true });
    const loaded = loadWorld(storage); assert.deepEqual(loaded.world, world);
    const expected = structuredClone(world); stepWorld(expected, 1600); stepWorld(loaded.world, 1600);
    assert.deepEqual(loaded.world, expected); assert.deepEqual(validateWorld(expected), { ok: true });
  }
});

test('CHECK-100: 新状態の欠損・範囲外・ID重複・不整合を拒否し主保存と予備を保護する', () => {
  for (const mutate of [
    w => { delete w.hydrology; }, w => { w.hydrology.level = 1.1; },
    w => { w.tiles[0].snow = 0; }, w => { w.tiles[0].snow = NaN; },
    w => { w.tiles.find(t => !t.shore).shallow = .2; },
    w => { w.flowerSeeds.push(structuredClone(w.flowerSeeds[0])); },
    w => { w.flowerSeeds[0].x = -1; }, w => { w.flowerSeeds[0].flight = 241; },
    w => { w.flowerSeeds[0].heritage.height = 2; },
    w => { w.butterflies[1].id = w.butterflies[0].id; },
    w => { w.butterflies[0].x += .5; }, w => { w.butterflies[0].targetFlowerId = w.nextFlowerId; },
    w => { delete w.butterflies[0].lastFlowerId; },
    ...['stockForage', 'storeFruit', 'retrieveFruit'].map(action => w => { w.character.action = action; }),
    w => { w.flowers[0].pollination = -1; }, w => { w.character.lastCacheTick = w.tick + 1; },
    w => { w.stats.windSeedsReleased = -1; }, w => { delete w.stats.butterflyVisits; },
  ]) {
    const world = activeWorld(); mutate(world);
    const storage = memoryStorage({ [SAVE_KEY]: 'keep', [BACKUP_KEY]: 'backup' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), 'keep'); assert.equal(storage.getItem(BACKUP_KEY), 'backup');
  }
});
