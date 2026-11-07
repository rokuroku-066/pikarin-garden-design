import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';

function garden() {
  const world = createWorld({ seed: '葉の下の草を保存', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.75, moisture: 0.5, fertility: 0.8, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 4, y: 4, leaves: 1, twigs: 1, comfort: 1, dampExposure: 0 });
  world.stats.leafHeaps = 7;
  Object.assign(world.character, { x: 4, y: 4, previousX: 4, previousY: 4,
    action: 'sleep', intent: 'sleep', target: { x: 4, y: 4 }, path: [], actionTicks: 0, moveCooldown: 0,
    hunger: 10, energy: 20, light: 80, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null,
    lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601, memory: [], experiences: [] });
  tileAt(world, 34, 25).litter = 1;
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function carryingPlan() {
  const world = garden();
  tileAt(world, 12, 10).litter = 0.16;
  tileAt(world, 14, 10).litter = 0.48;
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'walk', intent: 'heap', target: { x: 14, y: 10 },
    path: [{ x: 13, y: 10 }, { x: 14, y: 10 }], actionTicks: 0,
    hunger: 15, energy: 90, light: 90, carrying: 'leaf', carryingFrom: { x: 12, y: 10 }, materialKind: 'leaf' });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

const as17 = world => ({ ...structuredClone(world), simulationVersion: 17 });
function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('旧17の主/予備は草・葉・非ゼロの山実績・運搬計画を版以外すべて保ち、初回予備に原文を残す（CHECK-08/36）', () => {
  const previous = as17(carryingPlan()), raw = JSON.stringify(previous, null, 1);
  for (const source of ['primary', 'backup']) {
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 17);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assertLegacyFieldsEqual(as17(loaded.world), previous, '草を遡って減らさず、既存実績と経路も保持');
    assert.equal(loaded.world.stats.leafHeaps, 7);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.deepEqual(loadWorld(storage).world, loaded.world);
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const currentRaw = storage.getItem(SAVE_KEY), next = previous.character.path[0];
    stepWorld(loaded.world);
    assert.deepEqual({ x: loaded.world.character.x, y: loaded.world.character.y }, next);
    assert.deepEqual(loaded.world.character.path, previous.character.path.slice(1), '計画を引き直さない');
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), currentRaw, '2回目以降は直前の正常保存を予備にする');
  }
});

test('草が厚い葉の下で減る途中と葉を除いた後の回復途中を保存しても実tickの続きが一致する', () => {
  const world = garden(), point = { x: 34, y: 25 };
  for (const phase of ['covered', 'recovering']) {
    // 回復側の葉の除去だけは制御条件。草は抑制を実計算した直前の値を使う。
    if (phase === 'recovering') tileAt(world, point.x, point.y).litter = 0;
    const beforeGrass = tileAt(world, point.x, point.y).grass;
    const continuous = structuredClone(world);
    stepWorld(continuous, 180);
    stepWorld(world, 67);
    const restarted = resume(world);
    stepWorld(restarted, 113); stepWorld(world, 113);
    assert.deepEqual(restarted, continuous, phase);
    assert.deepEqual(world, continuous, phase);
    const afterGrass = tileAt(world, point.x, point.y).grass;
    assert.ok(phase === 'covered' ? afterGrass < beforeGrass : afterGrass > beforeGrass, phase);
    assert.deepEqual(validateWorld(restarted), { ok: true });
  }
});

test('実採取から運搬・集積の途中を再開しても、一束と山の成功件数を重複しない', () => {
  const world = carryingPlan(), c = world.character;
  tileAt(world, 12, 10).litter = 0.32;
  Object.assign(c, { action: 'rake', intent: 'rake', target: { x: 12, y: 10 }, path: [],
    carrying: null, carryingFrom: null, actionTicks: 7 });
  const start = structuredClone(world), checkpoints = new Map([['raking', { offset: 0, world: structuredClone(world) }]]);
  for (let offset = 1; offset <= 80; offset++) {
    stepWorld(world);
    const stage = c.intent === 'heap' && c.path.length ? 'carrying'
      : c.intent === 'heap' && c.actionTicks === 19 ? 'heap-finishing'
        : world.stats.leafHeaps === 8 ? 'completed' : null;
    if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
  }
  assert.deepEqual([...checkpoints.keys()], ['raking', 'carrying', 'heap-finishing', 'completed']);
  assert.equal(world.stats.leafHeaps, start.stats.leafHeaps + 1);
  assert.equal(world.stats.materialsGathered, start.stats.materialsGathered + 1);
  assert.ok(tileAt(world, 12, 10).litter < 0.16);
  const heap = tileAt(world, 14, 10), beforeDecay = .64 - heap.visits * .02;
  const environmentUpdates = Math.floor(world.tick / 20) - Math.floor(start.tick / 20);
  // 各更新で一つの流入元から最大.004、同セルの流出も最大.004。正味の偏差をこの幅で挟む。
  const transportBound = environmentUpdates * .004;
  const lossBound = transportBound + environmentUpdates * .0003;
  assert.ok(lossBound < .16, '輸送/分解の幅を一束未満に保ち、重複搬入や未搬入を許さない');
  assert.ok(heap.litter <= Math.min(1, beforeDecay + transportBound) && heap.litter >= beforeDecay - lossBound,
    '一束の搬入と実通行に、分解と一段輸送の理論的有限幅だけを加える');
  for (const [stage, checkpoint] of checkpoints) {
    const restarted = resume(checkpoint.world);
    stepWorld(restarted, 80 - checkpoint.offset);
    assert.deepEqual(restarted, world, stage);
    assert.deepEqual(validateWorld(restarted), { ok: true });
  }
});

test('旧17の草・葉・正式な山実績・経路の不正値を移行で補正せず、正常予備を守る', () => {
  const previous = as17(carryingPlan()), backup = JSON.stringify(previous);
  for (const mutate of [
    world => { tileAt(world, 34, 25).litter = -0.01; },
    world => { tileAt(world, 34, 25).grass = 1.01; },
    world => { delete world.stats.leafHeaps; },
    world => { world.stats.leafHeaps = -1; },
    world => { world.stats.leafHeaps = '7'; },
    world => { world.character.path[0] = { x: 14, y: 10 }; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null, String(mutate));
    assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 17);
    assertLegacyFieldsEqual(as17(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup, '破損主保存で正常予備を置換しない');
  }
});

test('未来版の主保存は旧17予備から復元できても上書きしない', () => {
  const previous = as17(carryingPlan()), backup = JSON.stringify(previous);
  for (const field of ['version', 'simulationVersion']) {
    const future = carryingPlan(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 17);
    assertLegacyFieldsEqual(as17(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
