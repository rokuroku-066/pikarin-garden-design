import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION, NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden() {
  const world = createWorld({ seed: '寝床観察の途中を引き継ぐ', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  // 現行37の保存契約を使い、観察の工程だけを作業間隔で隔離する。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .6,
    moisture: .7, fertility: .6, shade: 0, wear: 0, visits: 0, puddle: .1,
    footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.bushes = []; world.seeds = [];
  world.flowers = [{ lightReserve: 0, id: 0, x: 4, y: 5, kind: 0, phase: 'bud', progress: .4, vitality: 1, reserve: .8 }];
  world.nextFlowerId = 1; world.nextTreeId = 8;
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 3, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  Object.assign(world.nest, { x: 16, y: 12, leaves: 2.4, twigs: 2.1, repairs: 19, comfort: .95, dampExposure: .41 });
  world.abandonedNests = [{ x: 6, y: 4, leaves: 1.7, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 2, nestBuilds: 26, leafHeaps: 8, inspections: 11 });
  Object.assign(world.character, { x: 16, y: 14, previousX: 16, previousY: 14,
    action: 'explore', intent: 'explore', facing: 'back', target: null, path: [], actionTicks: 0,
    lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: world.tick, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [] });
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

const as19 = world => ({ ...structuredClone(world), simulationVersion: 19 });
function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function oldPlan(kind) {
  const world = garden(), c = world.character;
  let point, target, path, ticks, facing;
  if (kind === 'root') {
    point = target = { x: 16, y: 12 }; path = []; ticks = 7; facing = 'front';
    Object.assign(world.nest, { leaves: 0, twigs: 0, comfort: 0 });
  } else if (kind === 'west') {
    point = { x: 13, y: 12 }; target = { x: 15, y: 12 };
    path = [{ x: 14, y: 12 }, target]; ticks = 4; facing = 'right';
  } else if (kind === 'south') {
    point = target = { x: 16, y: 13 }; path = []; ticks = 19; facing = 'back';
  } else {
    point = target = { x: 4, y: 4 }; path = []; ticks = 7; facing = 'front';
  }
  Object.assign(c, point, { previousX: point.x, previousY: point.y, target, path, facing,
    action: path.length ? 'walk' : 'inspect', intent: 'inspect',
    inspectKind: kind === 'flower' ? 'flower' : 'nest', inspectFlowerId: kind === 'flower' ? 0 : null,
    actionTicks: ticks, lastDecisionTick: world.tick - 12, lastLeisureTick: world.tick - 12 });
  assert.deepEqual(validateWorld(world), { ok: true });
  return as19(world);
}

test('旧19の主/予備は根元・隣接計画と花ID0を版以外すべて保持し、初回予備へ原文を残す（CHECK-08/44）', () => {
  for (const kind of ['root', 'west', 'south', 'flower']) {
    const previous = oldPlan(kind), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 19);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assertLegacyFieldsEqual(as19(loaded.world), previous, '乱数・経路・経過・材料・経験・倒木順と集計を一切補正しない');
      assert.deepEqual(loadWorld(storage).world, loaded.world);
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw);
      const firstCurrent = storage.getItem(SAVE_KEY), continuous = structuredClone(loaded.world);
      stepWorld(loaded.world);
      if (previous.character.path.length) {
        assert.deepEqual({ x: loaded.world.character.x, y: loaded.world.character.y }, previous.character.path[0]);
        assert.deepEqual(loaded.world.character.path, previous.character.path.slice(1));
      } else if (kind !== 'south') {
        assert.equal(loaded.world.character.actionTicks, previous.character.actionTicks + 1);
        assert.equal(loaded.world.character.inspectKind, previous.character.inspectKind);
        assert.equal(loaded.world.character.facing, previous.character.facing);
      } else assert.equal(loaded.world.stats.inspections, previous.stats.inspections + 1, '19tickの旧南隣計画を残り1tickで終える');
      const restored = resume(loaded.world);
      stepWorld(loaded.world, 59); stepWorld(restored, 59); stepWorld(continuous, 60);
      assert.deepEqual(restored, continuous); assert.deepEqual(loaded.world, continuous);
      assert.equal(continuous.stats.inspections, previous.stats.inspections + 1, '旧計画を一度だけ完了する');
      assert.deepEqual(validateWorld(continuous), { ok: true });
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), firstCurrent, '以後の予備は直前の正常な現行保存');
    }
  }
});

test('新地点の選択・実歩行・到着・20tick完了を途中再開しても全世界が一致する', () => {
  const initial = garden(), world = structuredClone(initial), checkpoints = new Map();
  for (let offset = 1; offset <= 55; offset++) {
    stepWorld(world);
    const c = world.character;
    const stage = c.intent === 'inspect' && c.inspectKind === 'nest'
      ? c.path.length ? c.x === initial.character.x && c.y === initial.character.y ? 'planned' : 'walking'
        : c.actionTicks === 0 ? 'arrived' : c.actionTicks === 7 ? 'observing' : c.actionTicks === 19 ? 'finishing' : null
      : world.stats.inspections === initial.stats.inspections + 1 ? 'completed' : null;
    if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    if (stage === 'completed') break;
  }
  assert.deepEqual([...checkpoints.keys()], ['planned', 'walking', 'arrived', 'observing', 'finishing', 'completed']);
  assert.deepEqual(checkpoints.get('planned').world.character.target, { x: 16, y: 10 });
  assert.equal(checkpoints.get('arrived').world.stats.steps, initial.stats.steps + 4);
  assert.equal(checkpoints.get('observing').world.character.facing, 'front');
  const continuous = structuredClone(initial); stepWorld(continuous, 70);
  assert.equal(continuous.stats.inspections, initial.stats.inspections + 1);
  assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '本物の環境更新も進める');
  for (const [stage, checkpoint] of checkpoints) {
    const restored = resume(checkpoint.world); stepWorld(restored, 70 - checkpoint.offset);
    assert.deepEqual(restored, continuous, stage);
    assert.deepEqual(validateWorld(restored), { ok: true });
  }
});

test('植物の発生後も観察を続け、雨・足場消失・移転での中断と再開を重複しない', () => {
  for (const stage of ['walking', 'observing']) for (const cause of ['rain', 'flower', 'water', 'moved']) {
    if (stage === 'observing' && cause === 'water') continue;
    const world = garden(); stepWorld(world);
    if (stage === 'observing') {
      for (let i = 0; i < 50 && world.character.path.length; i++) stepWorld(world);
      assert.equal(world.character.action, 'inspect'); stepWorld(world, 7);
    }
    const count = world.stats.inspections, before = resume(world);
    // 目的地を水面へ変えた一時状態は保存形式の陸地条件を満たさないため、
    // 有効な計画を保存・再開してから両世界へ同じ外的変化を与える。
    for (const branch of [world, before]) {
      if (cause === 'rain') branch.weather = 'rain';
      if (cause === 'flower') branch.flowers.push({ lightReserve: 0, id: branch.nextFlowerId++, ...branch.character.target,
        kind: 1, phase: 'dormant', progress: 0, vitality: 1, reserve: 1 });
      if (cause === 'water') tileAt(branch, branch.character.target.x, branch.character.target.y).terrain = 'water';
      if (cause === 'moved') Object.assign(branch.nest, { x: 30, y: 22 });
    }
    stepWorld(world); stepWorld(before);
    assert.equal(world.character.inspectKind === 'nest', cause === 'flower', `${stage}/${cause}`);
    assert.equal(world.stats.inspections, count);
    assert.deepEqual(before, world);
    const after = resume(world); stepWorld(world, 40); stepWorld(after, 40);
    assert.deepEqual(after, world);
    assert.equal(world.stats.inspections, count + (cause === 'flower' ? 1 : 0));
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('破損旧19の材料・観察・経路を移行で隠さず、未来版と正常な旧予備を保護する', () => {
  const previous = oldPlan('west'), backup = JSON.stringify(previous);
  for (const mutate of [
    w => { w.nest.leaves = NEST_MATERIAL_CAPACITY + .1; },
    w => { w.abandonedNests[0].twigs = NEST_MATERIAL_CAPACITY + .1; },
    w => { w.character.inspectFlowerId = 0; },
    w => { w.character.path = [{ x: 15, y: 12 }]; },
    w => { w.character.target = { x: 16, y: 12 }; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null); assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 19);
    assertLegacyFieldsEqual(as19(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = garden(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 19);
    assertLegacyFieldsEqual(as19(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
