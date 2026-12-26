import { nestStructure } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { findPath, tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { MAX_ABANDONED_NESTS, NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function relocating(arrived = false) {
  const world = createWorld({ seed: 'nest-relocation-save' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.8, wear: 0, shade: 0, puddle: 0, moisture: 0.5, fertility: 0.4, twigs: 0 });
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
    { ...nestStructure(), x: reuse ? 14 : 4, y: reuse ? 10 : 4, leaves: 0.3, twigs: 0.4 },
    { ...nestStructure(), x: 5, y: 4, leaves: 0.2, twigs: 0.1 },
    { ...nestStructure(), x: 6, y: 4, leaves: 0.4, twigs: 0.2 },
    { ...nestStructure(), x: 7, y: 4, leaves: 0.1, twigs: 0.3 },
  ];
}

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
    world => { delete world.abandonedNests[0].architecture; },
    world => { delete world.abandonedNests[0].materialTraits; },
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
    const normal = storage.primary;
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.primary, normal);
    assert.equal(storage.backup, null);
    const raw = JSON.stringify(world), recovery = memoryStorage({ primary: raw, backup: normal });
    assert.equal(loadWorld(recovery).source, 'backup');
    assert.equal(recovery.primary, raw);
    assert.equal(recovery.backup, normal);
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
  assert.deepEqual(world.abandonedNests.map(({ x, y, leaves, twigs }) => ({ x, y, leaves, twigs })), [{ x: 10, y: 10, leaves: 0.64, twigs: 0.48 }]);
  const after = resume(world); stepWorld(world); stepWorld(after);
  assert.deepEqual(after, world);
  assert.equal(after.stats.nestMoves, 1);
});

test('旧居の再利用と5か所目の還元直前の保存でも材料を二重移動しない', () => {
  for (const reuse of [false, true]) {
    const world = relocating(true); remnants(world, reuse);
    const source = { ...world.abandonedNests[0] };
    const ground = tileAt(world, source.x, source.y);
    Object.assign(ground, { twigs: 0.97, fertility: 0.2 });
    const restored = resume(world);
    stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world);
    assert.equal(world.abandonedNests.length, MAX_ABANDONED_NESTS);
    assert.equal(world.abandonedNests.some(nest => nest.x === source.x && nest.y === source.y), false);
    if (reuse) {
      assert.equal(world.nest.leaves, source.leaves);
      assert.equal(world.nest.twigs, source.twigs);
      assert.equal(ground.twigs, 0.97);
      assert.equal(ground.fertility, 0.2);
    } else {
      assert.equal(world.nest.leaves, 0);
      assert.equal(world.nest.twigs, 0);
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
  world.abandonedNests = [{ ...nestStructure(), x: 4, y: 4, leaves: 0.001, twigs: 0.001 }];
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
