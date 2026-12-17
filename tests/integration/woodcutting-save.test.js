import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

function garden() {
  const world = createWorld({ seed: '伐採と実運搬の保存再開', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  // 現行37の保存契約を使い、伐採の工程だけを作業間隔で隔離する。
  world.character.lastNestWorkTick = world.tick;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .8, fertility: .5, grass: .6, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [
    { id: 0, x: 14, y: 10, shape: 0xffffffff, growth: .8, fruit: 0, vitality: .8, exhaustion: .4 },
    { id: 1, x: 12, y: 8, shape: 8, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
    { id: 2, x: 12, y: 12, shape: 9, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
  ];
  world.nextTreeId = 8;
  world.flowers = []; world.bushes = []; world.seeds = [];
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 6, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 2.4, twigs: 0, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [{ x: 27, y: 20, leaves: 2.1, twigs: 2.3 }];
  Object.assign(world.stats, { nestMoves: 3, leafHeaps: 8, inspections: 11 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    hunger: 15, energy: 90, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: 0,
    experiences: [{ kind: 'sunbathe', x: 9, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateNestComfort(world);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function planned(stage = 'walking') {
  const world = garden(), c = world.character;
  Object.assign(c, { action: 'walk', intent: 'chop', target: { x: 13, y: 10 },
    path: [{ x: 11, y: 10 }, { x: 12, y: 10 }, { x: 13, y: 10 }], actionTicks: 5,
    lastBuildTick: world.tick, materialKind: 'twig', cutTarget: { id: 0, x: 14, y: 10 } });
  if (stage === 'chopping') Object.assign(c, { x: 13, y: 10, previousX: 13, previousY: 10,
    action: 'chop', path: [], actionTicks: 47, facing: 'right' });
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

test('伐採対象ID・左右足場・行動・実績の不整合を拒否し、消失対象の参照は保存できる', () => {
  const valid = planned();
  for (const mutate of [
    w => { delete w.character.cutTarget; },
    w => { w.character.cutTarget = null; },
    w => { w.character.cutTarget = {}; },
    ...[-1, .5, '0', 8].map(id => w => { w.character.cutTarget.id = id; }),
    ...[-1, 40, .5].map(x => w => { w.character.cutTarget.x = x; }),
    w => { w.character.cutTarget.y = 30; },
    w => { w.character.cutTarget.y = 9; },
    w => { tileAt(w, 14, 10).terrain = 'water'; },
    w => { w.character.intent = 'explore'; },
    w => { w.character.action = 'chop'; },
    w => { w.character.materialKind = 'leaf'; },
    w => { w.character.carrying = 'twig'; },
    w => { w.character.carryingFrom = { x: 14, y: 10 }; },
    w => { w.character.gatherSource = 'abandonedNest'; },
    w => { w.character.inspectKind = 'water'; },
    w => { w.character.inspectFlowerId = 0; },
    w => { delete w.stats.treesFelled; },
    ...[-1, .5, '0'].map(value => w => { w.stats.treesFelled = value; }),
  ]) {
    const broken = structuredClone(valid); mutate(broken);
    assert.equal(validateWorld(broken).ok, false);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null); assert.equal(saveWorld(broken, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  const idle = garden(); idle.character.action = 'chop';
  assert.equal(validateWorld(idle).ok, false);
  const arrived = planned('chopping'); arrived.character.action = 'walk';
  assert.equal(validateWorld(arrived).ok, false);
  for (const world of [planned(), planned('chopping')]) {
    world.trees = world.trees.filter(tree => tree.id !== 0);
    assert.deepEqual(validateWorld(world), { ok: true });
    assert.deepEqual(resume(world), world, '参照先が消失しても保存済み計画を勝手に補正しない');
  }
});

test('伐採への実歩行・48tick作業・所持・帰路・組込み前後の再開が環境更新を含む連続進行に一致する', () => {
  const initial = garden();
  // 新規の3セル足場まで2歩を確保し、出発と途中の歩行を別の保存状態で確認する。
  initial.character.x = 9; initial.character.previousX = 9;
  const world = structuredClone(initial), checkpoints = new Map();
  checkpoints.set('before-decision', { offset: 0, world: structuredClone(world) });
  for (let offset = 1; offset <= 160; offset++) {
    stepWorld(world);
    const c = world.character;
    const stages = c.cutTarget ? c.path.length ? [world.stats.steps ? 'outward' : 'planned']
      : [c.actionTicks === 0 ? 'arrived' : c.actionTicks === 47 ? 'before-fell' : 'chopping']
      : c.carrying === 'twig' ? ['carrying', c.path.length ? 'returning'
        : c.actionTicks === 23 ? 'before-build' : 'building']
        : world.stats.nestBuilds ? ['completed'] : [];
    for (const stage of stages) if (!checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    if (stages.includes('completed')) break;
  }
  for (const stage of ['before-decision', 'planned', 'outward', 'arrived', 'chopping', 'before-fell',
    'carrying', 'returning', 'building', 'before-build', 'completed']) assert.ok(checkpoints.has(stage), stage);
  assert.equal(checkpoints.get('before-fell').world.character.carrying, null);
  assert.equal(checkpoints.get('carrying').world.character.cutTarget, null);
  assert.equal(checkpoints.get('completed').world.stats.treesFelled, 1);
  assert.equal(checkpoints.get('completed').world.stats.nestBuilds, 1);
  const continuous = structuredClone(initial); stepWorld(continuous, 180);
  assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining);
  for (const [stage, checkpoint] of checkpoints) {
    const restored = resume(checkpoint.world); stepWorld(restored, 180 - checkpoint.offset);
    assert.deepEqual(restored, continuous, stage);
    assert.deepEqual(validateWorld(restored), { ok: true });
  }
});

test('対象消失直後と生活中断・所持後の返却を保存再開しても伐採と材料を重複しない', () => {
  for (const reason of ['missing', 'food', 'fruit', 'full', 'hungry']) {
    const world = planned('chopping');
    if (reason === 'missing') world.trees = world.trees.filter(tree => tree.id !== 0);
    if (reason === 'food') world.trees.find(tree => tree.id === 1).fruit = 0;
    if (reason === 'fruit') world.trees.find(tree => tree.id === 0).fruit = 1;
    if (reason === 'full') world.nest.twigs = 2.4;
    if (reason === 'hungry') world.character.hunger = 60;
    const restored = resume(world); stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world, reason);
    assert.equal(world.character.cutTarget, null, reason); assert.equal(world.stats.treesFelled, 0);
    const afterCancel = resume(world); stepWorld(world, 30); stepWorld(afterCancel, 30);
    assert.deepEqual(afterCancel, world, reason); assert.equal(world.stats.treesFelled, 0);
  }
  const world = planned('chopping'); stepWorld(world);
  assert.equal(world.character.carrying, 'twig'); assert.equal(world.stats.treesFelled, 1);
  world.character.hunger = 60;
  const foot = tileAt(world, world.character.x, world.character.y); foot.twigs = .95;
  const fertility = foot.fertility, restored = resume(world);
  stepWorld(world); stepWorld(restored);
  assert.deepEqual(restored, world); assert.equal(world.character.carrying, null);
  assert.equal(foot.twigs, 1); assert.ok(Math.abs(foot.fertility - fertility - .11 * .06) < 1e-10);
  const afterReturn = resume(world); stepWorld(world, 30); stepWorld(afterReturn, 30);
  assert.deepEqual(afterReturn, world); assert.equal(world.stats.treesFelled, 1); assert.equal(world.stats.nestBuilds, 0);
});

function atCuttingStance(span, side = -1, dy = 0) {
  const world = planned('chopping'), c = world.character;
  const foot = { x: c.cutTarget.x + span * side, y: c.cutTarget.y + dy };
  Object.assign(c, { ...foot, previousX: foot.x, previousY: foot.y, target: { ...foot },
    facing: side === -1 ? 'right' : 'left' });
  // 左右3セルの双方から食料2本へ届く配置にし、保存の足場条件と食料中断を混同しない。
  for (const tree of world.trees) if (tree.id !== c.cutTarget.id) tree.x = c.cutTarget.x;
  return world;
}

test('24の左右1/3セルの作業は保存再開でき、2セルや斜めを受け入れない（CHECK-52）', () => {
  for (const side of [-1, 1]) for (const span of [1, 3]) {
    const world = atCuttingStance(span, side), loaded = resume(world);
    stepWorld(world); stepWorld(loaded);
    assert.deepEqual(loaded, world, `${side}/${span}: 作業完了直前の再開一致`);
    assert.equal(world.stats.treesFelled, 1); assert.equal(world.character.carrying, 'twig');
  }
  for (const side of [-1, 1]) for (const [span, dy] of [[0, 0], [2, 0], [4, 0], [1, 1], [3, -1]]) {
    const world = atCuttingStance(span, side, dy), raw = JSON.stringify(world), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(validateWorld(world).ok, false, `${side}/${span}/${dy}`);
    assert.equal(loadWorld(storage).world, null); assert.equal(saveWorld(world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw, '不正な足場の原文を変更しない');
  }
});

test('消失対象と3セル歩行・対象消失直後を保存しても参照や伐採数を補正しない', () => {
  for (const span of [1, 3]) {
    const world = atCuttingStance(span);
    world.stats.treesFelled = 4;
    world.trees = world.trees.filter(tree => tree.id !== world.character.cutTarget.id);
    const raw = JSON.stringify(world), expected = structuredClone(world);
    const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: raw }));
    assert.deepEqual(loaded.world, expected);
    stepWorld(expected); stepWorld(loaded.world);
    assert.deepEqual(loaded.world, expected); assert.equal(loaded.world.stats.treesFelled, 4);
    assert.equal(loaded.world.character.cutTarget, null); assert.equal(loaded.world.character.carrying, null);
  }
  const world = garden(); world.character.x = 9; world.character.previousX = 9;
  stepWorld(world);
  assert.equal(world.character.intent, 'chop'); assert.equal(world.character.action, 'walk');
  assert.equal(Math.abs(world.character.target.x - world.character.cutTarget.x), 3);
  const loaded = resume(world); stepWorld(world, 160); stepWorld(loaded, 160);
  assert.deepEqual(loaded, world); assert.equal(world.stats.treesFelled, 1); assert.equal(world.stats.nestBuilds, 1);
});
