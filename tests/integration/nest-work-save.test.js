import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

const HOME = { x: 10, y: 10 }, NORTH = { x: 10, y: 9 }, SOURCE = { x: 13, y: 10 };
function branches(first, second) {
  return [{ parent: -1, direction: 4, length: 1 }, { parent: -1, direction: 0, length: 1 },
    { parent: 1, direction: first, length: .37, extra: ['枝の出生順と付加情報'] },
    { parent: 0, direction: second, length: .68 }];
}

function garden(kind = 'leaf') {
  const world = createWorld({ seed: '寝床の縁と枝履歴の保存', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .58, fertility: .6, grass: .6, shade: .12, wear: 0, visits: 0,
    puddle: .1, footprints: 0, litter: 0, twigs: 0 });
  world.trees = [
    { id: 5, x: 25, y: 21, shape: 0xffffffff, growth: 1, fruit: 3.25, vitality: .8,
      exhaustion: .2, branches: branches(2, 6) },
    { id: 0, x: 23, y: 17, shape: 0, growth: 1, fruit: 2.5, vitality: .9,
      exhaustion: .3, branches: branches(1, 5) },
  ];
  world.nextTreeId = 9;
  world.deadwood = [
    { id: 8, x: 5, y: 5, shape: 20, growth: 1, remaining: .42, branches: branches(7, 3) },
    { id: 7, x: 5, y: 5, shape: 30, growth: 1, remaining: .79, branches: branches(6, 2) },
  ];
  world.flowers = []; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, HOME, { leaves: kind === 'leaf' ? 0 : 2.4,
    twigs: kind === 'twig' ? 0 : 2.4, repairs: 7, dampExposure: .13 });
  world.abandonedNests = [{ x: 28, y: 20, leaves: 1.6, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 3, nestBuilds: 7, leafHeaps: 8, inspections: 11, treesFelled: 2 });
  Object.assign(world.character, HOME, { previousX: 10, previousY: 10, facing: 'left',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    hunger: 15, energy: 90, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, lastLeisureTick: world.tick, lastBuildTick: 0,
    memory: [{ x: 23, y: 17, fruit: 2.5, lastSeen: 590 }],
    experiences: [{ kind: 'sunbathe', x: 9, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  world.extra = { retained: '版変更で付加情報を消さない' };
  updateNestComfort(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function centerPlan(stage, kind = 'leaf') {
  const world = garden(kind), c = world.character;
  Object.assign(c, SOURCE, { previousX: 14, previousY: 10, facing: 'left', action: 'walk', intent: 'build',
    carrying: kind, carryingFrom: { x: 14, y: 10 }, materialKind: kind, target: { ...HOME },
    path: [{ x: 12, y: 10 }, { x: 11, y: 10 }, { ...HOME }], actionTicks: 7, moveCooldown: 1,
    lastBuildTick: 570 });
  if (stage !== 'walking') Object.assign(c, HOME, { previousX: 11, previousY: 10,
    action: 'build', path: [], facing: stage === 'arrived' ? 'left' : 'back',
    actionTicks: stage === 'arrived' ? 0 : 23, moveCooldown: 2 });
  assert.deepEqual(validateWorld(world), { ok: true });
  world.simulationVersion = 27;
  return world;
}

const migrated = world => withNeutralGenerations({ ...structuredClone(world), simulationVersion: SIMULATION_VERSION });
function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined); assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('旧27の主/予備は枝の履歴・中心への経路・向き・途中作業を版以外すべて保つ（CHECK-08/61）', () => {
  for (const kind of ['leaf', 'twig']) for (const stage of ['walking', 'arrived', 'before-build']) {
    const previous = centerPlan(stage, kind), expected = migrated(previous), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 27);
      assert.deepEqual(loaded.world, expected, '生木/倒木の非中立枝・配列順・shade・乱数・所持・向きを全比較');
      assert.deepEqual(loadWorld(storage).world, expected, '読み込みだけで枝や向きや経路を更新しない');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '新版の初回保存でも旧原文を保持');
      const firstCurrentRaw = storage.getItem(SAVE_KEY), direct = structuredClone(expected), restored = loadWorld(storage).world;
      assert.equal(loadWorld(storage).migratedFrom, undefined);
      for (let tick = 0; tick < 60; tick++) {
        if (direct.character.carrying === kind) assert.deepEqual(direct.character.target, HOME, '旧中心計画を北へ差し替えない');
        stepWorld(direct);
      }
      stepWorld(restored, 60);
      assert.deepEqual(restored, direct); assert.equal(restored.stats.nestBuilds, previous.stats.nestBuilds + 1);
      assert.equal(restored.character.carrying, null);
      assert.deepEqual(saveWorld(restored, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), firstCurrentRaw);
    }
  }
});

test('旧27の壊れた正式枝を中立化で救済せず、正常予備と未来版原文を保護する', () => {
  const previous = centerPlan('walking'), expected = migrated(previous), backup = JSON.stringify(previous, null, 1);
  for (const group of ['trees', 'deadwood']) for (const mutate of [
    t => { delete t.branches; }, t => { t.branches = { unknown: true }; },
    t => { t.branches[2].parent = 2; }, t => { t.branches[2].direction = 8; },
    t => { t.branches[2].length = -1; }, t => { t.branches[0].length = .9; },
  ]) {
    const broken = structuredClone(previous); mutate(broken[group][0]);
    const raw = JSON.stringify(broken), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 27);
    assert.deepEqual(loaded.world, expected); assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '壊れた旧27を正常予備にしない');
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = structuredClone(expected); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    assert.deepEqual(loadWorld(storage).world, expected);
    assert.equal(saveWorld(expected, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});

test('実採取から北1セルへ運び、到着・組込み直前/完了の再開が連続進行と一致する（CHECK-61）', () => {
  for (const kind of ['leaf', 'twig']) {
    const initial = garden(kind), field = kind === 'leaf' ? 'litter' : 'twigs';
    if (kind === 'leaf') {
      const tree = { id: initial.nextTreeId++, x: SOURCE.x + 1, y: SOURCE.y, growth: 1, vitality: 1, exhaustion: 0, fruit: 0, shape: 0 };
      initializeTreeStructure(tree); initial.trees.push(tree);
    } else tileAt(initial, SOURCE.x, SOURCE.y)[field] = .8;
    const world = structuredClone(initial), checkpoints = new Map();
    const remember = (stage, offset) => {
      if (!checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    };
    remember('before-decision', 0);
    for (let offset = 1; offset <= 100; offset++) {
      stepWorld(world);
      const c = world.character;
      if (c.intent === 'gather') remember(c.path.length ? 'gather-walk' : c.actionTicks === 11 ? 'before-pickup' : 'gathering', offset);
      if (c.intent === 'build' && c.carrying === kind) {
        assert.deepEqual(c.target, NORTH);
        remember(c.path.length ? 'carrying' : c.actionTicks === 0 ? 'arrived'
          : c.actionTicks === 23 ? 'before-build' : 'building', offset);
        if (!c.path.length) {
          assert.deepEqual({ x: c.x, y: c.y }, NORTH); assert.equal(c.facing, 'front');
        }
      }
      if (world.stats.nestBuilds > initial.stats.nestBuilds) { remember('completed', offset); break; }
    }
    for (const stage of ['before-decision', 'gather-walk', 'gathering', 'before-pickup', 'carrying',
      'arrived', 'building', 'before-build', 'completed']) assert.ok(checkpoints.has(stage), `${kind}: ${stage}`);
    assert.equal(checkpoints.get('before-build').world.character.carrying, kind);
    assert.equal(checkpoints.get('completed').world.character.carrying, null);
    assert.equal(world.stats.materialsGathered, initial.stats.materialsGathered + 1);
    assert.equal(world.stats.nestBuilds, initial.stats.nestBuilds + 1);
    const continuous = structuredClone(initial); stepWorld(continuous, 120);
    assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '実環境の風化更新も進める');
    for (const [stage, checkpoint] of checkpoints) {
      const restored = resume(checkpoint.world); stepWorld(restored, 120 - checkpoint.offset);
      assert.deepEqual(restored, continuous, `${kind}: ${stage}`);
      assert.deepEqual(validateWorld(restored), { ok: true });
    }
  }
});

test('北での作業中断と満量時の足元返却は保存再開後も一束だけを戻す', () => {
  for (const kind of ['leaf', 'twig']) for (const reason of ['hungry', 'full']) {
    const world = migrated(centerPlan('before-build', kind)), c = world.character;
    Object.assign(c, NORTH, { previousX: NORTH.x, previousY: NORTH.y, target: { ...NORTH }, facing: 'front' });
    if (reason === 'hungry') c.hunger = 60;
    else world.nest[kind === 'leaf' ? 'leaves' : 'twigs'] = 2.4;
    const foot = tileAt(world, NORTH.x, NORTH.y), field = kind === 'leaf' ? 'litter' : 'twigs';
    foot[field] = kind === 'leaf' ? 0 : .95;
    const before = foot.fertility, builds = world.stats.nestBuilds, restored = resume(world);
    stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world); assert.equal(world.character.carrying, null);
    assert.equal(foot[field], kind === 'leaf' ? 0 : 1);
    assert.ok(Math.abs(foot.fertility - before - (kind === 'leaf' ? .16 : .11) * .06) < 1e-10);
    assert.equal(world.stats.nestBuilds, builds);
    const returned = resume(world); stepWorld(world, 30); stepWorld(returned, 30);
    assert.deepEqual(returned, world); assert.equal(world.stats.nestBuilds, builds);
  }
});
