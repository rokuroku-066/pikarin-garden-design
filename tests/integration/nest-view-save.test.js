import { flowerTraits, nestStructure } from '../support/garden-traits.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function garden() {
  const world = createWorld({ seed: '寝床観察の途中を引き継ぐ', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  // 現行37の保存契約を使い、観察の工程だけを作業間隔で隔離する。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .6,
    moisture: .7, fertility: .6, shade: 0, wear: 0, visits: 0, puddle: .1,
    footprints: 0, twigs: 0 });
  world.trees = []; world.bushes = []; world.seeds = [];
  world.flowers = [{ ...flowerTraits(), id: 0, x: 4, y: 5, kind: 0, phase: 'bud', progress: .4, vitality: 1, reserve: .8 }];
  world.nextFlowerId = 1; world.nextTreeId = 8;
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 3, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  Object.assign(world.nest, { x: 16, y: 12, leaves: 2.4, twigs: 2.1, repairs: 19, comfort: .95, dampExposure: .41 });
  world.abandonedNests = [{ ...nestStructure(), x: 6, y: 4, leaves: 1.7, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 2, nestBuilds: 26, inspections: 11 });
  Object.assign(world.character, { x: 16, y: 14, previousX: 16, previousY: 14,
    action: 'explore', intent: 'explore', facing: 'back', target: null, path: [], actionTicks: 0,
    lastDecisionTick: 0, lastLeisureTick: 0, lastBuildTick: world.tick, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [], experiences: [] });
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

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
      if (cause === 'flower') branch.flowers.push({ ...flowerTraits(), id: branch.nextFlowerId++, ...branch.character.target,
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
