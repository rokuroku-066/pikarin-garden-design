import test from 'node:test';
import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { furnishingWorld, atNestWork } from '../support/nest-furnishing-fixtures.js';
import { memoryStorage } from './memory-storage.js';
import { withNeutralEmergence } from '../support/emergence-fixtures.js';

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
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  const expected = structuredClone(world);
  stepWorld(expected, ticks); stepWorld(loaded.world, ticks);
  assert.deepEqual(loaded.world, expected);
  assert.deepEqual(validateWorld(expected), { ok: true });
  return expected;
}

test('CHECK-90: 旧37の全7工程と歩行を主/予備から保ち、屋根だけを0へ移す', () => {
  for (const task of ['pillow', 'mat', 'frame', 'decor', 'fluff', 'align', 'reclaim']) {
    for (const walking of [false, true]) {
      const old = roofWorld(); old.simulationVersion = 37; old.character.nestTask = task;
      old.stats.nestFurnishings = 17; old.stats.nestTendings = 9;
      Object.assign(old.nest.architecture, { generation: 3, rim: [.1, .3, .2, .4], aspect: .2, weave: .8 });
      // 屋根が未定義の旧版。同名の未知値は部位・工程の実績とみなさない。
      old.nest.furnishings.roof = { arbitrary: '未定義の屋根' };
      old.abandonedNests = [
        { x: 2, y: 3, leaves: .8, twigs: .6, furnishings: { pillow: .1, mat: .1, frame: .2,
          decor: .05, loft: .3, order: .4, roof: 99 } },
        { x: 3, y: 3, leaves: .1, twigs: .1 },
      ];
      if (walking) Object.assign(old.character, { x: 8, previousX: 8, action: 'walk', moveCooldown: 2,
        path: [{ x: 9, y: 9 }, { x: 10, y: 9 }] });
      else delete old.nest.furnishings.roof;
      old.extra = { retained: ['37の付加情報', task, walking] };
      const raw = JSON.stringify(old, null, 1), expected = withNeutralEmergence(old);
      expected.simulationVersion = SIMULATION_VERSION;
      expected.nest.furnishings.roof = expected.abandonedNests[0].furnishings.roof = 0;
      for (const source of ['primary', 'backup']) {
        const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
          : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
        const loaded = loadWorld(storage);
        assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 37);
        assert.deepEqual(loaded.world, expected, `${task}/${walking}/${source}`);
        assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
        assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
        assert.equal(storage.getItem(BACKUP_KEY), raw);
        assert.deepEqual(loadWorld(storage).world, expected);
      }
    }
  }
});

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
    w => { w.abandonedNests = [{ x: 2, y: 2, leaves: .2, twigs: .2,
      furnishings: { pillow: .1, decor: .05, roof: .1, mat: 0, frame: 0, loft: 0, order: 0 } }]; },
    w => { w.abandonedNests = [{ x: 2, y: 2, leaves: .2, twigs: .2,
      furnishings: { pillow: .1, decor: 0, mat: 0, frame: 0, loft: 0, order: 0 } }]; },
  ];
  for (const mutate of invalid) {
    const world = roofWorld(); mutate(world);
    const storage = memoryStorage({ [SAVE_KEY]: 'preserve', [BACKUP_KEY]: 'backup' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), 'preserve'); assert.equal(storage.getItem(BACKUP_KEY), 'backup');
  }
  const unsupported = roofWorld(); unsupported.nest.furnishings.frame = 0;
  unsupported.abandonedNests = [{ x: 2, y: 2, leaves: .2, twigs: 0,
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

test('CHECK-90: 旧37の壊れた家具/未定義工程を拒否し、未来版を現行保存で上書きしない', () => {
  for (const mutate of [w => { w.nest.furnishings.pillow = .4; },
    w => { delete w.nest.furnishings.order; }, w => { w.character.nestTask = 'roof'; }]) {
    const old = roofWorld(); old.simulationVersion = 37; old.character.nestTask = 'pillow';
    delete old.nest.furnishings.roof; mutate(old);
    const raw = JSON.stringify(old), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  const future = roofWorld(); future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw });
  assert.equal(loadWorld(storage).world, null);
  assert.equal(saveWorld(roofWorld(), storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
});
