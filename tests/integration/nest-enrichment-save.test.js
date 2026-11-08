import { assertLegacyFieldsEqual, withoutGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEST_MATERIAL_CAPACITY, SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden() {
  const world = createWorld({ seed: '寝床へ積み重ねた材料の保存', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.8, moisture: 0.5, fertility: 0.4, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 14, y: 10, leaves: 0.7, twigs: 0.8, repairs: 7, dampExposure: 0.3 });
  world.abandonedNests = [{ x: 5, y: 5, leaves: 0.9, twigs: 0.6 }, { x: 4, y: 5, leaves: 0.4, twigs: 0.8 }];
  Object.assign(world.stats, { nestBuilds: 11, nestMoves: 2, leafHeaps: 5 });
  Object.assign(world.character, { x: 12, y: 10, previousX: 11, previousY: 10, facing: 'right',
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [], actionTicks: 7, moveCooldown: 0,
    hunger: 10, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: 'twig', inspectKind: null, inspectFlowerId: null,
    lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601, memory: [], experiences: [] });
  Object.assign(tileAt(world, 12, 10), { litter: 0, twigs: 0.32 });
  updateNestComfort(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

const as18 = world => ({ ...structuredClone(world), simulationVersion: 18 });
function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('旧18の主/予備は材料・旧居・実績・採取計画を版以外すべて保ち、初回予備へ原文を残す（CHECK-08/14/19）', () => {
  const previous = as18(garden());
  Object.assign(previous.character, { x: 11, action: 'walk', path: [{ x: 12, y: 10 }], actionTicks: 5 });
  const raw = JSON.stringify(previous, null, 1);
  for (const source of ['primary', 'backup']) {
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 18);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assertLegacyFieldsEqual(as18(loaded.world), previous, '過去の補修回数から材料を足さない');
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.deepEqual(loadWorld(storage).world, loaded.world);
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const firstCurrentRaw = storage.getItem(SAVE_KEY);
    stepWorld(loaded.world);
    assert.deepEqual({ x: loaded.world.character.x, y: loaded.world.character.y }, previous.character.target);
    assert.deepEqual(loaded.world.character.path, [], '保存された一歩を引き直さず進む');
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), firstCurrentRaw, '以後は直前の正常保存を予備へ');
  }
});

test('1を越えた寝床への実採取・運搬・組込みを途中再開しても、一束と補修を重複しない', () => {
  for (const kind of ['leaf', 'twig']) {
    const world = garden(), field = kind === 'leaf' ? 'leaves' : 'twigs', groundField = kind === 'leaf' ? 'litter' : 'twigs';
    world.nest.leaves = 1.7; world.nest.twigs = 1.8; world.character.materialKind = kind;
    if (kind === 'leaf') {
      const tree = { id: 0, x: 13, y: 10, growth: 1, vitality: 1, exhaustion: 0, fruit: 0, shape: 0 };
      initializeTreeStructure(tree); world.trees = [tree]; world.nextTreeId = 1;
      world.character.gatherSource = 'tree'; world.character.gatherTarget = { id: 0, x: 13, y: 10 };
    }
    updateNestComfort(world);
    const initial = structuredClone(world), checkpoints = new Map([['gathering', { offset: 0, world: structuredClone(world) }]]);
    for (let offset = 1; offset <= 100; offset++) {
      stepWorld(world);
      const c = world.character;
      const stage = c.intent === 'build' && c.path.length ? 'carrying'
        : c.intent === 'build' && c.actionTicks === 23 ? 'building'
          : world.stats.nestBuilds === initial.stats.nestBuilds + 1 ? 'completed' : null;
      if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    }
    assert.deepEqual([...checkpoints.keys()], ['gathering', 'carrying', 'building', 'completed'], kind);
    assert.equal(world.stats.materialsGathered, initial.stats.materialsGathered + 1);
    assert.equal(world.stats.nestBuilds, initial.stats.nestBuilds + 1);
    assert.ok(world.nest[field] > initial.nest[field] + 0.15);
    if (kind === 'leaf') {
      assert.ok(world.trees[0].vitality < initial.trees[0].vitality);
      assert.equal(tileAt(world, 12, 10).litter, 0);
    } else assert.ok(tileAt(world, 12, 10)[groundField] < 0.17);
    for (const [stage, checkpoint] of checkpoints) {
      const restarted = resume(checkpoint.world);
      stepWorld(restarted, 100 - checkpoint.offset);
      assert.deepEqual(restarted, world, `${kind}/${stage}`);
      assert.deepEqual(validateWorld(restarted), { ok: true });
    }
  }
});

test('容量直前の組込み/満杯での返却と材料0/2.4の境界を保存し、再開後も一度だけ処理する', () => {
  for (const amount of [0, NEST_MATERIAL_CAPACITY]) {
    const world = garden();
    world.nest.leaves = amount; world.nest.twigs = amount;
    for (const nest of world.abandonedNests) { nest.leaves = amount; nest.twigs = amount; }
    updateNestComfort(world);
    assert.deepEqual(resume(world), world);
    assert.ok(world.nest.comfort >= 0 && world.nest.comfort <= 1);
  }
  for (const kind of ['leaf', 'twig']) for (const room of [0.16, 0.08]) {
    const world = garden(), field = kind === 'leaf' ? 'leaves' : 'twigs', groundField = kind === 'leaf' ? 'litter' : 'twigs';
    world.nest[field] = NEST_MATERIAL_CAPACITY - room;
    Object.assign(world.character, { x: 14, previousX: 14, action: 'build', intent: 'build',
      target: { x: 14, y: 10 }, path: [], actionTicks: 23, materialKind: kind,
      carrying: kind, carryingFrom: { x: 12, y: 10 } });
    updateNestComfort(world);
    const beforeBuilds = world.stats.nestBuilds, beforeAmount = world.nest[field], beforeSoil = tileAt(world, 14, 10).fertility, restarted = resume(world);
    stepWorld(world); stepWorld(restarted);
    assert.deepEqual(restarted, world);
    assert.equal(world.character.carrying, null);
    assert.equal(world.stats.nestBuilds, beforeBuilds + (room === 0.16 ? 1 : 0));
    assert.equal(world.nest[field], room === 0.16 ? NEST_MATERIAL_CAPACITY : beforeAmount);
    assert.equal(tileAt(world, 14, 10)[groundField], kind === 'leaf' || room === 0.16 ? 0 : 0.16);
    if (kind === 'leaf' && room !== .16) assert.ok(Math.abs(tileAt(world, 14, 10).fertility - beforeSoil - .16 * .06) < 1e-10);
    const after = resume(world);
    stepWorld(world, 12); stepWorld(after, 12);
    assert.deepEqual(after, world, '組込み/返却後の再開で同じ束を再処理しない');
  }
});

test('大きい寝床の移転前後と旧居再利用・風化途中を保存しても、材料の場所と順序を保つ', () => {
  for (const reuse of [false, true]) {
    const world = garden();
    Object.assign(world.nest, { leaves: 2.2, twigs: 2.4, dampExposure: 0.8 });
    tileAt(world, 14, 10).puddle = 1;
    world.abandonedNests = [{ x: reuse ? 18 : 5, y: reuse ? 10 : 5, leaves: 1.8, twigs: 2.1 }];
    Object.assign(world.character, { x: 18, previousX: 18, action: 'relocate', intent: 'relocate',
      target: { x: 18, y: 10 }, path: [], actionTicks: 31, materialKind: null });
    updateNestComfort(world);
    const oldMoves = world.stats.nestMoves, restarted = resume(world);
    stepWorld(world); stepWorld(restarted);
    assert.deepEqual(restarted, world);
    assert.equal(world.stats.nestMoves, oldMoves + 1);
    assert.deepEqual({ x: world.nest.x, y: world.nest.y }, { x: 18, y: 10 });
    assert.equal(world.nest.leaves, reuse ? 1.8 : 0);
    assert.equal(world.nest.twigs, reuse ? 2.1 : 0);
    assert.deepEqual(withoutGenerations(world).abandonedNests.at(-1), { x: 14, y: 10, leaves: 2.2, twigs: 2.4 });
    assert.equal(tileAt(world, 18, 10).litter, 0, '再利用分を地面へも重複して返さない');
    const afterMove = resume(world);
    stepWorld(world, 39); stepWorld(afterMove, 39);
    assert.deepEqual(afterMove, world);
    assert.ok(world.abandonedNests.at(-1).leaves > 2 && world.abandonedNests.at(-1).leaves < 2.2, '旧居を1へ切り詰めず実風化');
    const weathering = resume(world);
    stepWorld(world, 61); stepWorld(weathering, 61);
    assert.deepEqual(weathering, world);
    assert.deepEqual(validateWorld(world), { ok: true });
  }
});

test('旧18の偽装過量を新容量で受け入れず、現行の容量/comfort/型の破損でも正常予備を守る', () => {
  for (const version of [18, SIMULATION_VERSION]) {
    const valid = garden(); valid.simulationVersion = version;
    const maximum = version === 18 ? 1 : NEST_MATERIAL_CAPACITY, backup = JSON.stringify(valid);
    for (const mutate of [
      w => { w.nest.leaves = maximum + 0.000001; },
      w => { w.nest.twigs = maximum + 0.000001; },
      w => { w.abandonedNests[0].leaves = maximum + 0.000001; },
      w => { w.abandonedNests[0].twigs = maximum + 0.000001; },
      w => { w.nest.comfort = 1.000001; },
      w => { w.nest.leaves = -0.01; },
      w => { w.abandonedNests[0].twigs = '1'; },
    ]) {
      const broken = structuredClone(valid); mutate(broken);
      const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
      assert.equal(loadWorld(alone).world, null, `${version}/${mutate}`);
      assert.equal(alone.getItem(SAVE_KEY), raw);
      const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, 'backup');
      assertLegacyFieldsEqual(loaded.world, { ...valid, simulationVersion: SIMULATION_VERSION });
      assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
      if (version === SIMULATION_VERSION) assert.equal(saveWorld(broken, storage).ok, false);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), backup, '壊れた主保存で正常予備を上書きしない');
    }
  }
});

test('未来版の主保存は旧18予備から復元しても上書きしない', () => {
  const previous = as18(garden()), backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = garden(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 18);
    assertLegacyFieldsEqual(as18(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
