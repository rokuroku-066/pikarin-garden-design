import { nestStructure } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { furnishingWorld, atNestWork } from '../support/nest-furnishing-fixtures.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function roofWorld() {
  const world = furnishingWorld();
  Object.assign(world.nest.furnishings, { pillow: .24, mat: .2, frame: .4, decor: .08,
    roof: .16, loft: .65, order: .7 });
  Object.assign(world.character, { inspectKind: null, inspectFlowerId: null });
  atNestWork(world, 'roof', 11);
  world.character.lastNestWorkTick = world.tick - 11;
  return world;
}

function resume(world, ticks = 800) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  const expected = structuredClone(world);
  stepWorld(expected, ticks); stepWorld(loaded.world, ticks);
  assert.deepEqual(loaded.world, expected);
  assert.deepEqual(validateWorld(expected), { ok: true });
  return expected;
}

test('CHECK-90: 屋根の不足/過量/葉内訳と不正工程を拒否し、未支持の残材は保持する', () => {
  const invalid = [
    w => { delete w.nest.furnishings.roof; },
    w => { w.nest.furnishings.roof = null; },
    w => { w.nest.furnishings.roof = -.001; },
    w => { w.nest.furnishings.roof = .480001; },
    w => { w.nest.furnishings.roof = NaN; },
    w => { w.nest.leaves = .47; },
    w => { w.character.nestTask = 'roofRepair'; },
    w => { w.character.intent = 'explore'; },
    w => { w.character.carrying = 'leaf'; },
    w => { w.abandonedNests = [{ ...nestStructure(), x: 2, y: 2, leaves: .2, twigs: .2,
      furnishings: { pillow: .1, decor: .05, roof: .1, mat: 0, frame: 0, loft: 0, order: 0 } }]; },
    w => { w.abandonedNests = [{ ...nestStructure(), x: 2, y: 2, leaves: .2, twigs: .2,
      furnishings: { pillow: .1, decor: 0, mat: 0, frame: 0, loft: 0, order: 0 } }]; },
  ];
  for (const mutate of invalid) {
    const world = roofWorld(); mutate(world);
    const storage = memoryStorage({ primary: 'preserve', backup: 'backup' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.primary, 'preserve'); assert.equal(storage.backup, 'backup');
  }
  const unsupported = roofWorld(); unsupported.nest.furnishings.frame = 0;
  unsupported.abandonedNests = [{ ...nestStructure(), x: 2, y: 2, leaves: .2, twigs: 0,
    furnishings: { pillow: 0, decor: 0, roof: .2, mat: 0, frame: 0, loft: 0, order: 0 } }];
  const result = resume(unsupported, 1);
  assert.notEqual(result.character.nestTask, 'roof', '支持材を失った作業はロード後の再確認で中断');
  assert.equal(result.nest.furnishings.roof, unsupported.nest.furnishings.roof);
});

test('CHECK-90: 屋根へ歩く途中/作業途中/完成境界/雨の風化から全状態一致で再開する', () => {
  const walking = roofWorld();
  Object.assign(walking.character, { x: 8, previousX: 8, action: 'walk', actionTicks: 0,
    path: [{ x: 9, y: 9 }, { x: 10, y: 9 }] });
  resume(walking);
  for (const ticks of [0, 11, 23]) {
    const world = roofWorld(); world.character.actionTicks = ticks;
    world.character.lastNestWorkTick = world.tick - ticks;
    const finished = resume(world, 24 - ticks);
    assert.equal(finished.stats.nestFurnishings, world.stats.nestFurnishings + 1);
    assert.ok(finished.nest.furnishings.roof > world.nest.furnishings.roof);
    resume(finished);
    const wet = structuredClone(finished); wet.weather = 'rain';
    resume(wet);
  }
});
