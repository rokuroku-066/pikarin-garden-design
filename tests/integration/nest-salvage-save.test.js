import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function garden(kind = 'leaf') {
  const world = createWorld({ seed: '旧居材の原文と採取途中', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  // 現行37の保存契約を使い、回収の工程だけを作業間隔で隔離する。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .8, fertility: .5, grass: .6, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 6, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  world.nextTreeId = 8;
  Object.assign(world.nest, { x: 10, y: 10, leaves: kind === 'leaf' ? 0 : 2.4,
    twigs: kind === 'twig' ? 0 : 2.4, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [{ x: 12, y: 10, leaves: kind === 'leaf' ? .8 : 0, twigs: kind === 'twig' ? .8 : 0 },
    { x: 27, y: 20, leaves: 2.1, twigs: 2.3 }];
  Object.assign(world.stats, { nestMoves: 3, leafHeaps: 8, inspections: 11 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    hunger: 15, energy: 90, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: 0,
    experiences: [{ kind: 'sunbathe', x: 9, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateNestComfort(world);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function planned(stage, kind = 'leaf') {
  const world = garden(kind), c = world.character;
  Object.assign(c, { action: 'walk', intent: 'gather', target: { x: 12, y: 10 },
    path: [{ x: 11, y: 10 }, { x: 12, y: 10 }], actionTicks: 5,
    lastBuildTick: world.tick, materialKind: kind, gatherSource: 'abandonedNest' });
  if (stage === 'gathering') Object.assign(c, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', path: [], actionTicks: 11 });
  if (stage === 'building') Object.assign(c, { action: 'walk', intent: 'build', x: 11, y: 10,
    previousX: 12, previousY: 10, target: { x: 10, y: 10 }, path: [{ x: 10, y: 10 }],
    carrying: kind, carryingFrom: { x: 12, y: 10 }, gatherSource: null });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage); assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('旧居へ向かう・到着・採取直前・所持・帰路・組込み直前の再開が実環境更新を含む連続進行と一致する', () => {
  for (const kind of ['leaf', 'twig']) {
    const initial = garden(kind), world = structuredClone(initial), checkpoints = new Map();
    checkpoints.set('before-decision', { offset: 0, world: structuredClone(world) });
    for (let offset = 1; offset <= 100; offset++) {
      stepWorld(world);
      const c = world.character;
      const stage = c.gatherSource === 'abandonedNest' ? c.path.length
        ? world.stats.steps ? 'outward' : 'planned' : c.actionTicks === 0 ? 'arrived'
          : c.actionTicks === 11 ? 'before-pickup' : null
        : c.carrying === kind ? c.path.length ? world.stats.steps > 2 ? 'returning' : 'carrying'
          : c.actionTicks === 0 ? 'build-arrival' : c.actionTicks === 23 ? 'before-build' : null
          : world.stats.nestBuilds ? 'completed' : null;
      if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
      if (stage === 'completed') break;
    }
    assert.deepEqual([...checkpoints.keys()], ['before-decision', 'planned', 'outward', 'arrived', 'before-pickup',
      'carrying', 'returning', 'build-arrival', 'before-build', 'completed']);
    assert.equal(checkpoints.get('before-pickup').world.character.carrying, null);
    assert.equal(checkpoints.get('carrying').world.character.gatherSource, null);
    assert.equal(checkpoints.get('completed').world.stats.materialsGathered, 1);
    assert.equal(checkpoints.get('completed').world.stats.nestBuilds, 1);
    const continuous = structuredClone(initial); stepWorld(continuous, 120);
    assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining);
    for (const [stage, checkpoint] of checkpoints) {
      const restored = resume(checkpoint.world); stepWorld(restored, 120 - checkpoint.offset);
      assert.deepEqual(restored, continuous, `${kind}: ${stage}`);
      assert.deepEqual(validateWorld(restored), { ok: true });
    }
  }
});

test('旧居の残量不足/消失直後も保存でき、次の更新の中断と所持後の足元返却は再開しても重複しない', () => {
  for (const missing of [false, true]) {
    const world = planned('gathering');
    if (missing) world.abandonedNests.shift(); else world.abandonedNests[0].leaves = .159;
    tileAt(world, 12, 10).twigs = .48;
    assert.deepEqual(validateWorld(world), { ok: true });
    const restored = resume(world); stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world); assert.equal(world.character.gatherSource, null);
    assert.equal(world.stats.materialsGathered, 0); assert.equal(world.character.carrying, null);
    assert.equal(tileAt(world, 12, 10).twigs, .48);
    assert.equal(tileAt(world, 12, 10).litter, 0);
  }
  for (const kind of ['leaf', 'twig']) {
    const world = planned('gathering', kind); stepWorld(world);
    assert.equal(world.character.carrying, kind); assert.equal(world.character.gatherSource, null);
    const field = kind === 'leaf' ? 'litter' : 'twigs', foot = tileAt(world, 12, 10);
    foot[field] = kind === 'leaf' ? 0 : .95; world.character.hunger = 60;
    const before = foot.fertility, restored = resume(world);
    stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world); assert.equal(foot[field], kind === 'leaf' ? 0 : 1);
    assert.ok(Math.abs(foot.fertility - before - (kind === 'leaf' ? .16 : .11) * .06) < 1e-10);
    assert.equal(world.character.carrying, null); assert.equal(world.stats.nestBuilds, 0);
    const afterReturn = resume(world); stepWorld(world, 30); stepWorld(afterReturn, 30);
    assert.deepEqual(afterReturn, world); assert.equal(world.stats.materialsGathered, 1);
    assert.equal(world.stats.nestBuilds, 0); assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('採取元と行動の整合性を検証する', () => {
  const valid = planned('walking');
  for (const mutate of [
    w => { delete w.character.gatherSource; },
    w => { w.character.gatherSource = 'ground'; },
    w => { w.character.intent = 'explore'; },
    w => { w.character.carrying = 'leaf'; },
    w => { w.character.carryingFrom = { x: 12, y: 10 }; },
    w => { w.character.action = 'gather'; },
    w => { w.character.materialKind = null; },
    w => { w.character.target = { x: 13, y: 10 }; },
  ]) {
    const broken = structuredClone(valid); mutate(broken);
    assert.equal(validateWorld(broken).ok, false);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null); assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  const arrived = planned('gathering'); arrived.character.action = 'walk';
  assert.equal(validateWorld(arrived).ok, false, '到着後の旧居採集はgather');
});
