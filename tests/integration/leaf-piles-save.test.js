import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

// 地形と出発計画だけを整える。採取・実運搬・集積・環境更新は実tickで進める。
function raking() {
  const world = createWorld({ seed: '落ち葉の山を保存', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.5, moisture: 0.5, fertility: 0.5, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 4, y: 4, leaves: 1, twigs: 1, dampExposure: 0 });
  tileAt(world, 12, 10).litter = 0.32;
  tileAt(world, 14, 10).litter = 0.48;
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'right', action: 'walk', intent: 'rake', target: { x: 12, y: 10 },
    path: [{ x: 11, y: 10 }, { x: 12, y: 10 }], actionTicks: 0, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: 'leaf', inspectKind: null, inspectFlowerId: null,
    lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601,
    memory: [], experiences: [] });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function asVersion16(world) {
  const previous = structuredClone(world);
  previous.simulationVersion = 16;
  delete previous.stats.leafHeaps;
  return previous;
}

function previousPlan(kind = 'flower', walking = true) {
  const world = raking();
  const c = world.character;
  c.action = walking ? 'walk' : 'inspect'; c.intent = 'inspect';
  c.inspectKind = 'flower'; c.inspectFlowerId = 0; c.materialKind = null;
  c.target = { x: 12, y: 10 };
  world.flowers = [{ lightReserve: 0, id: 0, x: 15, y: 10, kind: 0, phase: 'bloom', progress: 0.3, vitality: 1, reserve: 0.8 }];
  world.nextFlowerId = 1;
  if (kind !== 'flower') {
    c.intent = kind === 'fruit' ? 'carry' : 'build';
    c.action = walking ? (kind === 'fruit' ? 'carry' : 'walk') : kind === 'fruit' ? 'eat' : 'build';
    c.inspectKind = null; c.inspectFlowerId = null;
    c.carrying = kind; c.carryingFrom = { x: 8, y: 10 };
    c.materialKind = kind === 'fruit' ? null : kind;
    if (kind !== 'fruit') Object.assign(world.nest, c.target);
  }
  if (!walking) {
    Object.assign(c, { x: 12, y: 10, previousX: 12, previousY: 10, path: [], actionTicks: 7 });
  }
  return asVersion16(world);
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function carryingLeaves() {
  const world = raking();
  for (let i = 0; i < 40 && world.character.intent !== 'heap'; i++) stepWorld(world);
  assert.equal(world.character.intent, 'heap');
  assert.equal(world.character.carrying, 'leaf');
  assert.deepEqual(world.character.carryingFrom, { x: 12, y: 10 });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

test('旧16の主/予備は花ID0・途中経路・所持物を保ち、新実績だけ0で補う（CHECK-08/34）', () => {
  assert.equal(createWorld().stats.leafHeaps, 0);
  const legacy = createWorld({}, { legacySize: true });
  assert.equal(Object.hasOwn(legacy.stats, 'leafHeaps'), false, '検証用旧6には新実績を混ぜない');
  assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(legacy) })).world.stats.leafHeaps, 0);
  for (const kind of ['flower', 'fruit', 'leaf', 'twig']) for (const walking of [true, false]) {
    const previous = previousPlan(kind, walking), raw = JSON.stringify(previous, null, 1);
    for (const source of ['primary', 'backup']) {
      const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
        : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(storage);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 16);
      assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
      assert.equal(loaded.world.stats.leafHeaps, 0);
      assertLegacyFieldsEqual(asVersion16(loaded.world), previous, `${kind}/${walking}: 既存全状態を保持`);
      assert.deepEqual(loadWorld(storage).world, loaded.world, '再読込で再抽選・計画変更をしない');
      assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
      assert.equal(storage.getItem(BACKUP_KEY), raw, '初回保存で旧原文を保持');
      const uninterrupted = structuredClone(loaded.world);
      stepWorld(loaded.world, 7);
      const restarted = resume(loaded.world);
      stepWorld(restarted, 53); stepWorld(uninterrupted, 60);
      assert.deepEqual(restarted, uninterrupted);
      assert.deepEqual(validateWorld(restarted), { ok: true });
    }
  }
});

test('旧15だけ隣接花IDを補い、旧16の消失参照は保ち、未知の山作り実績は引き継がない', () => {
  const old15 = previousPlan('flower', false);
  old15.simulationVersion = 15; old15.flowers[0].x = 13;
  old15.character.inspectFlowerId = { unknown: true };
  old15.stats.leafHeaps = 99;
  const loaded15 = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(old15) }));
  assert.equal(loaded15.migratedFrom, 15);
  assert.equal(loaded15.world.character.inspectFlowerId, 0);
  assert.equal(loaded15.world.stats.leafHeaps, 0);
  const old16 = previousPlan('flower', false);
  old16.flowers = []; old16.stats.leafHeaps = { unknown: true };
  const loaded16 = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(old16) }));
  assert.equal(loaded16.migratedFrom, 16);
  assert.equal(loaded16.world.character.inspectFlowerId, 0, '消失直後も正規IDを改変しない');
  assert.equal(loaded16.world.stats.leafHeaps, 0);
  const before = resume(loaded16.world);
  stepWorld(before); stepWorld(loaded16.world);
  assert.deepEqual(before, loaded16.world);
  assert.equal(before.character.inspectFlowerId, null, '次の実行で対象消失を処理');
});

test('採取への歩行・採取直前・実運搬・集積直前/後の保存再開が連続実行と一致する', () => {
  const world = raking(), initial = structuredClone(world);
  const checkpoints = new Map([['planned', { offset: 0, world: structuredClone(world) }]]);
  for (let offset = 1; offset <= 80; offset++) {
    stepWorld(world);
    assert.deepEqual(validateWorld(world), { ok: true });
    const c = world.character;
    const stage = c.intent === 'rake' ? c.action === 'rake'
      ? c.actionTicks === 0 ? 'rake-arrived' : c.actionTicks === 11 ? 'rake-finishing' : null : null
      : c.intent === 'heap' ? c.path.length ? 'carrying'
        : c.actionTicks === 0 ? 'heap-arrived' : c.actionTicks === 19 ? 'heap-finishing' : null
        : world.stats.leafHeaps === 1 ? 'completed' : null;
    if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
  }
  assert.deepEqual([...checkpoints.keys()], ['planned', 'rake-arrived', 'rake-finishing', 'carrying',
    'heap-arrived', 'heap-finishing', 'completed']);
  assert.equal(world.stats.leafHeaps, 1);
  assert.ok(tileAt(world, 12, 10).litter < 0.17, '一束を実在の元から取り除いた');
  const heap = tileAt(world, 14, 10), beforeDecay = .64 - heap.visits * .02;
  const environmentUpdates = Math.floor(world.tick / 20) - Math.floor(initial.tick / 20);
  // 一方向の一段輸送は、同セルの正味量を一更新あたり最大.004だけ上下させる。
  const transportBound = environmentUpdates * .004;
  const lossBound = transportBound + environmentUpdates * .0003;
  assert.ok(lossBound < .16, '輸送/分解の幅を一束未満に保ち、重複搬入や未搬入を許さない');
  assert.ok(heap.litter <= Math.min(1, beforeDecay + transportBound) && heap.litter >= beforeDecay - lossBound,
    '実運搬・実通行と、一段輸送/分解の有限量を区別する');
  assert.equal(world.stats.nestBuilds, initial.stats.nestBuilds, '寝床補修と混同しない');
  for (const [stage, checkpoint] of checkpoints) {
    const restarted = resume(checkpoint.world);
    stepWorld(restarted, 80 - checkpoint.offset);
    assert.deepEqual(restarted, world, stage);
  }
});

test('採取前と葉の運搬後の生活中断も再開一致し、足元返却を重複しない', () => {
  for (const carrying of [false, true]) for (const full of [false, true]) {
    const world = carrying ? carryingLeaves() : raking();
    const c = world.character;
    tileAt(world, c.x, c.y).litter = full ? 1 : 0.2;
    c.hunger = 60;
    const restarted = resume(world), before = structuredClone(world);
    stepWorld(world); stepWorld(restarted);
    assert.deepEqual(restarted, world);
    assert.equal(c.carrying, null);
    assert.equal(c.materialKind, null);
    assert.equal(world.stats.leafHeaps, 0);
    const foot = tileAt(world, before.character.x, before.character.y);
    const previousFoot = tileAt(before, before.character.x, before.character.y);
    assert.equal(foot.litter, Math.min(1, previousFoot.litter + (carrying ? 0.16 : 0)));
    assert.ok(Math.abs(foot.fertility - previousFoot.fertility - (carrying && full ? 0.16 * 0.06 : 0)) < 1e-12);
    const afterReturn = resume(world);
    stepWorld(world, 40); stepWorld(afterReturn, 40);
    assert.deepEqual(afterReturn, world);
    assert.equal(world.stats.leafHeaps, 0);
  }
});

test('新行動の所持物・元位置・目標・作業状態と実績の不整合は保存を拒否する', () => {
  const rake = raking(), heap = carryingLeaves();
  for (const [base, mutations] of [[rake, [
    w => { w.character.carrying = 'leaf'; }, w => { w.character.carryingFrom = { x: 3, y: 3 }; },
  ]], [heap, [
    w => { w.character.carrying = null; }, w => { w.character.carrying = 'twig'; },
    w => { w.character.carryingFrom = null; }, w => { w.character.carryingFrom = { x: -1, y: 0 }; },
  ]], [heap, [
    w => { w.character.materialKind = null; }, w => { w.character.materialKind = 'twig'; },
    w => { w.character.target = null; }, w => { w.character.target.x += 1; },
    w => { w.character.action = 'heap'; }, w => { w.character.path = []; },
    w => { w.character.inspectKind = 'water'; },
    w => { w.character.actionTicks = -1; }, w => { w.character.actionTicks = 0.5; },
    w => { delete w.stats.leafHeaps; },
    ...[-1, 0.5, '1'].map(value => w => { w.stats.leafHeaps = value; }),
  ]]]) for (const mutate of mutations) {
    const storage = memoryStorage();
    assert.deepEqual(saveWorld(base, storage), { ok: true });
    const raw = storage.getItem(SAVE_KEY), bad = structuredClone(base); mutate(bad);
    assert.equal(validateWorld(bad).ok, false, String(mutate));
    assert.equal(saveWorld(bad, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('旧版の新行動・壊れた旧16を移行で補修せず、未来版と正常予備の原文を守る', () => {
  const backup = JSON.stringify(previousPlan('flower'));
  for (const world of [raking(), carryingLeaves()]) {
    const old = asVersion16(world), raw = JSON.stringify(old);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 16);
    assert.equal(storage.getItem(SAVE_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  for (const mutate of [
    w => { delete w.character.inspectFlowerId; },
    w => { w.character.path[0].x += 2; }, w => { w.character.carrying = 'invented'; },
  ]) {
    const bad = previousPlan('flower'); mutate(bad);
    const raw = JSON.stringify(bad), storage = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(storage).world, null);
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = raking(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup');
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
