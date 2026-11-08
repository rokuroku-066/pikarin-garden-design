import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { sunbathPose } from '../../src/character/sunbath-pose.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withoutEmergence } from '../support/emergence-fixtures.js';

function garden() {
  const world = createWorld({ seed: '陰になった日光浴の保存再開', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .6, moisture: .7, fertility: .7, wear: 0, visits: 0, puddle: 0,
    footprints: 0, litter: 0, twigs: 0 });
  // 陰を手動で維持せず、以後の環境更新でも実在する3本が足元を覆う条件。
  world.trees = [[10, 10], [9, 10], [10, 9]].map(([x, y], id) => ({ id, x, y,
    shape: id * 111, growth: 1, vitality: 1, exhaustion: .05, fruit: 1 }));
  world.nextTreeId = 8;
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 6, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  world.flowers = [{ lightReserve: 0, id: 0, x: 4, y: 5, kind: 1, phase: 'bud', progress: .4, vitality: 1, reserve: .8 }];
  world.nextFlowerId = 1; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, { x: 16, y: 12, leaves: 1.8, twigs: 2.4, comfort: .95, repairs: 19, dampExposure: .41 });
  world.abandonedNests = [{ x: 6, y: 4, leaves: 1.7, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 2, nestBuilds: 26, leafHeaps: 8, inspections: 11 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'front', action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 },
    path: [], actionTicks: 18, moveCooldown: 0, lastDecisionTick: 560,
    hunger: 10, energy: 90, light: 40, wetness: .2, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [],
    experiences: [{ kind: 'sunbathe', x: 10, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateShade(world);
  assert.equal(tileAt(world, 10, 10).shade, 1); assert.equal(sunbathPose(world), null);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

const as20 = world => ({ ...structuredClone(world), simulationVersion: 20 });
function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.migratedFrom, undefined); assert.deepEqual(loaded.world, world);
  assert.deepEqual(sunbathPose(loaded.world), sunbathPose(world));
  return loaded.world;
}

function oldPlan(stage) {
  const world = garden(), c = world.character;
  if (stage === 'walking') Object.assign(c, { action: 'walk', actionTicks: 19,
    target: { x: 14, y: 10 }, path: [11, 12, 13, 14].map(x => ({ x, y: 10 })) });
  if (stage === 'recovering') Object.assign(c, { x: 14, y: 10, previousX: 14, previousY: 10,
    target: { x: 14, y: 10 }, actionTicks: 7, sunbathGain: 2.5, sunbathRecorded: false });
  assert.deepEqual(validateWorld(world), { ok: true });
  return as20(world);
}

test('旧20の主/予備は日光浴と歩行の計画・全状態・原文を保持し、最初の保存で旧原文を予備へ残す（CHECK-08/47）', () => {
  for (const stage of ['waiting', 'walking', 'recovering']) for (const source of ['primary', 'backup']) {
    const previous = oldPlan(stage), raw = JSON.stringify(previous, null, 1);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 20);
    assert.equal(loaded.world.simulationVersion, SIMULATION_VERSION);
    assertLegacyFieldsEqual(as20(loaded.world), previous, '材料2.4・旧居・倒木順・花ID・経験・乱数も版以外そのまま');
    assert.deepEqual(loadWorld(storage).world, loaded.world, '読み込みだけでは再計画しない');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    const firstCurrent = storage.getItem(SAVE_KEY);
    stepWorld(loaded.world);
    if (stage === 'walking') {
      assert.equal(loaded.world.character.x, 11); assert.equal(loaded.world.character.y, 10);
      assert.deepEqual(loaded.world.character.path, previous.character.path.slice(1));
      assert.deepEqual(loaded.world.character.target, previous.character.target, '移動中の20tick境界では経路を引き直さない');
    } else {
      assert.equal(loaded.world.character.actionTicks, previous.character.actionTicks + 1);
      assert.deepEqual(loaded.world.character.target, previous.character.target);
    }
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), firstCurrent);
    assert.deepEqual(validateWorld(loaded.world), { ok: true });
  }
});

test('再選択直前・新計画・実歩行・到着・受光・学習の途中再開が、環境更新を含む連続進行と一致する', () => {
  const initial = garden(), world = structuredClone(initial), checkpoints = new Map();
  checkpoints.set('before-check', { offset: 0, world: structuredClone(world) });
  for (let offset = 1; offset <= 90; offset++) {
    stepWorld(world);
    const c = world.character;
    const stage = offset === 1 ? 'at-19'
      : c.path.length ? world.stats.steps === initial.stats.steps ? 'planned' : 'walking'
        : c.action === 'sunbathe' && c.actionTicks === 0 ? 'arrived'
          : checkpoints.has('arrived') && c.actionTicks === 7 ? 'collecting'
            : checkpoints.has('arrived') && c.sunbathRecorded ? 'learned' : null;
    if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    if (stage === 'learned') break;
  }
  assert.deepEqual([...checkpoints.keys()], ['before-check', 'at-19', 'planned', 'walking', 'arrived', 'collecting', 'learned']);
  const planned = checkpoints.get('planned').world, arrived = checkpoints.get('arrived').world;
  assert.ok(planned.character.path.length > 1); assert.equal(planned.character.sunbathGain, 0);
  assert.equal(planned.character.sunbathRecorded, false); assert.equal(planned.stats.steps, initial.stats.steps);
  assert.equal(arrived.stats.steps - initial.stats.steps, planned.character.path.length);
  assert.ok(sunbathPose(arrived)); assert.ok(checkpoints.get('collecting').world.character.light > arrived.character.light);
  assert.equal(checkpoints.get('learned').world.character.experiences.length, 2);
  const continuous = structuredClone(initial); stepWorld(continuous, 120);
  assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '実際の環境更新も進んでいる');
  for (const [stage, checkpoint] of checkpoints) {
    const restored = resume(checkpoint.world);
    stepWorld(restored, 120 - checkpoint.offset);
    assert.deepEqual(restored, continuous, stage);
    assert.deepEqual(validateWorld(restored), { ok: true });
  }
});

test('明所に届かない保存は複数の判定後も経過を保ち、旧20と移行後21・途中再開で同じ休息を続ける', () => {
  const initial = garden();
  initial.flowers = []; initial.deadwood = []; initial.abandonedNests = [];
  // 同じ株元での寝床分解が37の実と記憶へ作用するため、この日光浴比較だけ空床にする。
  Object.assign(initial.nest, { x: 10, y: 10, leaves: 0, twigs: 0, comfort: 0 });
  for (const tile of initial.tiles) Object.assign(tile, { terrain: 'water', grass: 0, moisture: 1, puddle: 0 });
  for (const tree of initial.trees) Object.assign(tileAt(initial, tree.x, tree.y), { terrain: 'land', grass: .6, moisture: .7 });
  updateShade(initial);
  const previous = as20(initial), loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(previous) }));
  assert.equal(loaded.migratedFrom, 20); assertLegacyFieldsEqual(as20(loaded.world), previous);
  // 旧状態の保持は読み込み直後に比較。継続世界は現行の枝成長も含めて比較する。
  const expected = initializeFixtureBranches(withNeutralGenerations({ ...structuredClone(previous), simulationVersion: SIMULATION_VERSION }));
  const world = loaded.world, originalPlan = structuredClone(world.character.target);
  stepWorld(world, 21);
  assert.equal(world.character.actionTicks, 39); assert.deepEqual(world.character.target, originalPlan);
  const restored = resume(world);
  stepWorld(world, 39); stepWorld(restored, 39); stepWorld(previous, 60); stepWorld(expected, 60);
  assert.equal(world.character.actionTicks, 78); assert.deepEqual(world.character.target, originalPlan);
  assert.equal(world.stats.steps, initial.stats.steps); assert.equal(sunbathPose(world), null);
  assert.equal(world.character.sunbathRecorded, true); assert.equal(world.character.sunbathGain, initial.character.sunbathGain);
  // 39の葉の即時土還元で実量とその観測記憶は変わる。休息の計画・身体・時計は保持する。
  const { memory: newMemory, ...newRest } = withoutEmergence(world).character;
  const { memory: oldMemory, ...oldRest } = withoutEmergence(previous).character;
  assert.deepEqual(newRest, oldRest, '旧20でも移行後でも同じ休息を続ける');
  assert.deepEqual(world, expected); assert.deepEqual(restored, world);
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('旧20の破損を移行で隠さず、未来版の主原文と正常な旧予備を保護する', () => {
  const previous = oldPlan('walking'), backup = JSON.stringify(previous);
  for (const mutate of [
    w => { w.character.sunbathGain = -1; },
    w => { w.character.sunbathRecorded = 'true'; },
    w => { tileAt(w, 10, 10).shade = 1.01; },
    w => { w.character.path[0] = { x: 12, y: 10 }; },
    w => { w.nest.leaves = 2.5; },
  ]) {
    const broken = structuredClone(previous); mutate(broken);
    const raw = JSON.stringify(broken), alone = memoryStorage({ [SAVE_KEY]: raw });
    assert.equal(loadWorld(alone).world, null); assert.equal(alone.getItem(SAVE_KEY), raw);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 20);
    assertLegacyFieldsEqual(as20(loaded.world), previous);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
  for (const field of ['version', 'simulationVersion']) {
    const future = garden(); future[field]++;
    const raw = JSON.stringify(future), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
    const loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.equal(loaded.migratedFrom, 20);
    assertLegacyFieldsEqual(as20(loaded.world), previous);
    assert.equal(saveWorld(loaded.world, storage).ok, false);
    assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
  }
});
