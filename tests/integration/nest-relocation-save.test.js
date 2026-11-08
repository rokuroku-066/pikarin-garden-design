import { assertLegacyFieldsEqual, withoutGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { MAX_ABANDONED_NESTS, SIMULATION_VERSION, NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function version7(world) {
  const previous = structuredClone(world);
  delete previous.deadwood;
  previous.simulationVersion = 7;
  delete previous.nest.dampExposure;
  delete previous.abandonedNests;
  delete previous.stats.nestMoves;
  return previous;
}

function relocating(arrived = false) {
  const world = createWorld({ seed: 'nest-relocation-save' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.8, wear: 0, shade: 0, puddle: 0, moisture: 0.5, fertility: 0.4, litter: 0, twigs: 0 });
  world.trees = []; world.seeds = []; world.flowers = []; world.bushes = [];
  world.tick = 600; world.weather = 'sunny';
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0.64, twigs: 0.48, repairs: 4, dampExposure: 0.8 });
  tileAt(world, 10, 10).puddle = 1;
  updateNestComfort(world);
  Object.assign(world.character, { x: arrived ? 14 : 11, y: 10,
    previousX: arrived ? 14 : 10, previousY: 10, facing: 'right',
    action: arrived ? 'relocate' : 'walk', intent: 'relocate', target: { x: 14, y: 10 },
    actionTicks: arrived ? 31 : 5, moveCooldown: 0, carrying: null, carryingFrom: null,
    hunger: 15, energy: 90, light: 90, wetness: 0, memory: [], experiences: [],
    materialKind: null, inspectKind: null, lastDecisionTick: 600, lastBuildTick: 600, lastLeisureTick: 600 });
  world.character.path = findPath(world, world.character, world.character.target);
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const restored = loadWorld(storage).world;
  assert.deepEqual(restored, world);
  return restored;
}

function remnants(world, reuse = false) {
  world.abandonedNests = [
    { x: reuse ? 14 : 4, y: reuse ? 10 : 4, leaves: 0.3, twigs: 0.4 },
    { x: 5, y: 4, leaves: 0.2, twigs: 0.1 },
    { x: 6, y: 4, leaves: 0.4, twigs: 0.2 },
    { x: 7, y: 4, leaves: 0.1, twigs: 0.3 },
  ];
}

test('v7の主保存と予備を移行し、旧全状態・乱数・原文と再開一致を保つ（CHECK-08/19）', () => {
  for (const climate of ['mild', 'dry', 'wet']) {
    const previous = version7(createWorld({ seed: `nest-migration-${climate}`, climate }));
    const raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source);
      assert.equal(loaded.migratedFrom, 7);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(version7(loaded.world), previous);
      assert.equal(loaded.world.nest.dampExposure, 0);
      assert.deepEqual(loaded.world.abandonedNests, []);
      assert.equal(loaded.world.stats.nestMoves, 0);
      assert.deepEqual(validateWorld(loaded.world), { ok: true });
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      assert.equal(loadWorld(storage).migratedFrom, undefined);
      const uninterrupted = structuredClone(loaded.world);
      stepWorld(uninterrupted, 2400);
      stepWorld(loaded.world, 1100);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      const continued = loadWorld(storage).world;
      stepWorld(continued, 1300);
      assert.deepEqual(continued, uninterrupted);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('旧版の未知の移転フィールドを履歴として信頼せず、新項目を0と空配列で補う', () => {
  const previous = version7(createWorld());
  previous.nest.dampExposure = 2;
  previous.abandonedNests = 'unknown-future-data';
  previous.stats.nestMoves = -5;
  const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, 7);
  assert.equal(loaded.world.nest.dampExposure, 0);
  assert.deepEqual(loaded.world.abandonedNests, []);
  assert.equal(loaded.world.stats.nestMoves, 0);
  assertLegacyFieldsEqual(version7(loaded.world), version7(previous));
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
  assert.equal(storage.getItem(BACKUP_KEY), raw);
});

test('壊れたv7の既存項目や旧版の移転行動を補完で正常扱いしない', () => {
  for (const mutate of [
    world => { delete world.nest.leaves; },
    world => { world.nest.twigs = 2; },
    world => { world.character.path = [{ x: -1, y: 0 }]; },
    world => { delete world.bushes[0].reserve; },
    world => { world.width = 32; world.height = 24; },
  ]) {
    const previous = version7(createWorld()); mutate(previous);
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
  for (const version of [1, 2, 3, 4, 5, 6, 7]) {
    const previous = version < 7 ? createWorld({}, { legacySize: true }) : version7(createWorld());
    previous.simulationVersion = version;
    Object.assign(previous.character, { action: 'walk', intent: 'relocate',
      target: { x: previous.character.x, y: previous.character.y }, path: [] });
    const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.world, null, `版${version}の新しい移転目的を拒否する`);
    assert.match(loaded.error, /目的/);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('濡れ経験の境界と最大4か所の旧寝床を順序も含めて保存する', () => {
  for (const edge of [0, 1]) {
    const world = relocating();
    world.nest.dampExposure = edge;
    remnants(world);
    for (const nest of world.abandonedNests) { nest.leaves = edge; nest.twigs = 1 - edge; }
    assert.equal(world.abandonedNests.length, MAX_ABANDONED_NESTS);
    assert.deepEqual(resume(world), world);
  }
});

test('旧寝床・経験・回数・移動と定着の不整合を拒否して正常保存を守る', () => {
  const mutations = [
    world => { delete world.nest.dampExposure; },
    world => { world.nest.dampExposure = -0.1; },
    world => { world.nest.dampExposure = 1.1; },
    world => { world.nest.dampExposure = NaN; },
    world => { delete world.abandonedNests; },
    world => { world.abandonedNests = null; },
    world => { world.abandonedNests[0] = null; },
    world => { world.abandonedNests.push({ x: 8, y: 4, leaves: 0.1, twigs: 0.1 }); },
    world => { world.abandonedNests[1] = { ...world.abandonedNests[0] }; },
    world => { Object.assign(world.abandonedNests[0], { x: world.nest.x, y: world.nest.y }); },
    world => { world.abandonedNests[0].x = 0.5; },
    world => { world.abandonedNests[0].y = world.height; },
    world => { const nest = world.abandonedNests[0]; tileAt(world, nest.x, nest.y).terrain = 'water'; },
    world => { delete world.abandonedNests[0].leaves; },
    world => { world.abandonedNests[0].leaves = -0.1; },
    world => { world.abandonedNests[0].twigs = NEST_MATERIAL_CAPACITY + 0.1; },
    world => { delete world.stats.nestMoves; },
    world => { world.stats.nestMoves = -1; },
    world => { world.stats.nestMoves = 0.5; },
    world => { world.stats.nestMoves = Number.MAX_SAFE_INTEGER + 1; },
    world => { world.character.carrying = 'fruit'; },
    world => { world.character.carrying = 'leaf'; },
    world => { world.character.target = null; },
    world => { world.character.target = { x: 15, y: 10 }; },
    world => { world.character.action = 'relocate'; },
    world => { world.character.action = 'eat'; },
    world => { world.character.path = []; },
    world => { Object.assign(world.character, { action: 'relocate', intent: 'explore' }); },
  ];
  for (const mutate of mutations) {
    const world = relocating(); remnants(world);
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const normal = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), normal);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    const raw = JSON.stringify(world), recovery = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: normal });
    assert.equal(loadWorld(recovery).source, 'backup');
    assert.equal(recovery.getItem(SAVE_KEY), raw);
    assert.equal(recovery.getItem(BACKUP_KEY), normal);
  }
});

test('歩行中と到着後の保存から同じtickで一度だけ寝床を移す', () => {
  for (const checkpoint of [0, 3, 8, 25, 38]) {
    const world = relocating(), control = structuredClone(world);
    stepWorld(control, 120);
    stepWorld(world, checkpoint);
    const restored = resume(world);
    stepWorld(restored, 120 - checkpoint);
    assert.deepEqual(restored, control, `${checkpoint}tickで中断`);
    assert.equal(restored.stats.nestMoves, 1);
    assert.equal(restored.diary.filter(entry => entry.type === 'nest-move').length, 1);
    assert.deepEqual({ x: restored.nest.x, y: restored.nest.y }, { x: 14, y: 10 });
    assert.equal(restored.abandonedNests.length, 1);
    assert.ok(restored.abandonedNests[0].leaves > 0, '旧材料は旧座標に残り風化する');
    assert.deepEqual(validateWorld(restored), { ok: true });
  }
  const world = relocating(true), restored = resume(world);
  assert.deepEqual({ x: restored.nest.x, y: restored.nest.y }, { x: 10, y: 10 }, '31tickでは旧寝床を保持');
  stepWorld(world); stepWorld(restored);
  assert.deepEqual(restored, world);
  assert.deepEqual({ x: world.nest.x, y: world.nest.y }, { x: 14, y: 10 });
  assert.equal(world.nest.leaves, 0);
  assert.equal(world.nest.twigs, 0);
  assert.deepEqual(withoutGenerations(world).abandonedNests, [{ x: 10, y: 10, leaves: 0.64, twigs: 0.48 }]);
  const after = resume(world); stepWorld(world); stepWorld(after);
  assert.deepEqual(after, world);
  assert.equal(after.stats.nestMoves, 1);
});

test('旧居の再利用と5か所目の還元直前の保存でも材料を二重移動しない', () => {
  for (const reuse of [false, true]) {
    const world = relocating(true); remnants(world, reuse);
    const source = { ...world.abandonedNests[0] };
    const ground = tileAt(world, source.x, source.y);
    Object.assign(ground, { litter: 0, twigs: 0.97, fertility: 0.2 });
    const restored = resume(world);
    stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world);
    assert.equal(world.abandonedNests.length, MAX_ABANDONED_NESTS);
    assert.equal(world.abandonedNests.some(nest => nest.x === source.x && nest.y === source.y), false);
    if (reuse) {
      assert.equal(world.nest.leaves, source.leaves);
      assert.equal(world.nest.twigs, source.twigs);
      assert.equal(ground.litter, 0, '再利用分を地面へも重複還元しない');
      assert.equal(ground.twigs, 0.97);
      assert.equal(ground.fertility, 0.2);
    } else {
      assert.equal(world.nest.leaves, 0);
      assert.equal(world.nest.twigs, 0);
      assert.equal(ground.litter, 0);
      assert.equal(ground.twigs, 1);
      assert.ok(Math.abs(ground.fertility - (0.2 + (source.leaves + 0.37) * 0.06)) < 1e-12);
    }
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('濡れ経験と旧居の風化途中を保存しても更新と土への還元が一致する', () => {
  const world = relocating();
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'sleep', intent: 'sleep', target: { x: 10, y: 10 }, path: [], energy: 20 });
  world.nest.dampExposure = 0.3;
  world.abandonedNests = [{ x: 4, y: 4, leaves: 0.001, twigs: 0.001 }];
  const control = structuredClone(world);
  stepWorld(control, 160);
  stepWorld(world, 39);
  assert.ok(world.nest.dampExposure > 0.3 && world.abandonedNests[0].leaves < 0.001);
  const restored = resume(world);
  stepWorld(restored, 121);
  assert.deepEqual(restored, control);
  assert.ok(restored.abandonedNests[0].twigs < 0.001);
  assert.ok(tileAt(restored, 4, 4).fertility > 0.4);
  assert.equal(restored.stats.nestMoves, 0);
  assert.deepEqual(validateWorld(restored), { ok: true });
});

test('未来版の主保存を旧v7予備から復元した世界で上書きしない', () => {
  const future = createWorld(); future.simulationVersion = SIMULATION_VERSION + 1;
  const raw = JSON.stringify(future), backup = JSON.stringify(version7(createWorld()));
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.migratedFrom, 7);
  assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw);
  assert.equal(storage.getItem(BACKUP_KEY), backup);
});
