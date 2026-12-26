import { neutralHeritage } from '../../src/simulation/heritage.js';
import { nestStructure } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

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
    puddle: .1, footprints: 0, twigs: 0 });
  world.trees = [
    { heritage: neutralHeritage(), id: 5, x: 25, y: 21, shape: 0xffffffff, growth: 1, fruit: 3.25, vitality: .8,
      exhaustion: .2, branches: branches(2, 6) },
    { heritage: neutralHeritage(), id: 0, x: 23, y: 17, shape: 0, growth: 1, fruit: 2.5, vitality: .9,
      exhaustion: .3, branches: branches(1, 5) },
  ];
  world.nextTreeId = 9;
  world.deadwood = [
    { heritage: neutralHeritage(), id: 8, x: 5, y: 5, shape: 20, growth: 1, remaining: .42, branches: branches(7, 3) },
    { heritage: neutralHeritage(), id: 7, x: 5, y: 5, shape: 30, growth: 1, remaining: .79, branches: branches(6, 2) },
  ];
  world.flowers = []; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, HOME, { leaves: kind === 'leaf' ? 0 : 2.4,
    twigs: kind === 'twig' ? 0 : 2.4, repairs: 7, dampExposure: .13 });
  world.abandonedNests = [{ ...nestStructure(), x: 28, y: 20, leaves: 1.6, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 3, nestBuilds: 7, inspections: 11, treesFelled: 2 });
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
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('実採取から北1セルへ運び、到着・組込み直前/完了の再開が連続進行と一致する（CHECK-61）', () => {
  for (const kind of ['leaf', 'twig']) {
    const initial = garden(kind);
    if (kind === 'leaf') {
      const tree = { heritage: neutralHeritage(), id: initial.nextTreeId++, x: SOURCE.x + 1, y: SOURCE.y, growth: 1, vitality: 1, exhaustion: 0, fruit: 0, shape: 0 };
      initializeTreeStructure(tree); initial.trees.push(tree);
    } else tileAt(initial, SOURCE.x, SOURCE.y).twigs = .8;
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
    const world = centerPlan('before-build', kind), c = world.character;
    Object.assign(c, NORTH, { previousX: NORTH.x, previousY: NORTH.y, target: { ...NORTH }, facing: 'front' });
    if (reason === 'hungry') c.hunger = 60;
    else world.nest[kind === 'leaf' ? 'leaves' : 'twigs'] = 2.4;
    const foot = tileAt(world, NORTH.x, NORTH.y);
    foot.twigs = kind === 'leaf' ? 0 : .95;
    const before = foot.fertility, builds = world.stats.nestBuilds, restored = resume(world);
    stepWorld(world); stepWorld(restored);
    assert.deepEqual(restored, world); assert.equal(world.character.carrying, null);
    assert.equal(foot.twigs, kind === 'leaf' ? 0 : 1);
    assert.ok(Math.abs(foot.fertility - before - (kind === 'leaf' ? .16 : .11) * .06) < 1e-10);
    assert.equal(world.stats.nestBuilds, builds);
    const returned = resume(world); stepWorld(world, 30); stepWorld(returned, 30);
    assert.deepEqual(returned, world); assert.equal(world.stats.nestBuilds, builds);
  }
});
