import { assertLegacyFieldsEqual, withNeutralGenerations } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { tramplingGarden, advanceTramplingCharacter as advance } from '../support/leaf-trampling-fixtures.js';
import { flowerLightGarden, arriveToShareLight } from '../support/flower-light-fixtures.js';
import { memoryStorage } from './memory-storage.js';

const upgraded = world => withNeutralGenerations({ ...structuredClone(world), simulationVersion: SIMULATION_VERSION });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

function oldPlan(stage, litter = .17) {
  const world = tramplingGarden({ litter, version: 31 }), c = world.character;
  Object.assign(c, { intent: 'gather', materialKind: 'leaf', lastBuildTick: world.tick });
  if (stage === 'gather') Object.assign(c, { x: 11, previousX: 10, action: 'gather', path: [], actionTicks: 11 });
  if (stage === 'carry' || stage === 'build') Object.assign(c, { x: 11, previousX: 11,
    action: 'walk', intent: 'build', carrying: 'leaf', carryingFrom: { x: 11, y: 10 },
    target: { x: 10, y: 9 }, path: [{ x: 10, y: 10 }, { x: 10, y: 9 }] });
  if (stage === 'build') Object.assign(c, { x: 10, y: 9, previousX: 10, previousY: 10,
    action: 'build', path: [], actionTicks: 23 });
  world.tiles[10 * world.width + 11].visits = 9;
  world.tiles[10 * world.width + 11].wear = .7;
  world.flowers = [{ id: 0, x: 30, y: 20, kind: 0, phase: 'bud', progress: .2, vitality: .8, reserve: .7, lightReserve: .09 }];
  world.stats.lightGifts = 7; world.extra = { retained: stage };
  return world;
}

test('旧31の4工程・通行済み地面・葉0を版以外保持し、主/予備の原文を残す（CHECK-08/73）', () => {
  for (const stage of ['walk', 'gather', 'carry', 'build']) for (const litter of [0, .17]) for (const source of ['primary', 'backup']) {
    const previous = oldPlan(stage, litter), raw = JSON.stringify(previous, null, 1);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage); assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 31);
    assertLegacyFieldsEqual(loaded.world, upgraded(previous), '過去の踏砕きを補完せず、経路・進捗・所持・光・乱数を保持');
    assert.equal(storage.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true }); assert.equal(storage.getItem(BACKUP_KEY), raw);
    if (stage === 'walk' && litter > 0) {
      advance(loaded.world); close(tileAt(loaded.world, 11, 10).litter, .15);
      assert.equal(loaded.world.character.action, 'gather', '旧計画を新規候補の.18で出発前に取り消さない');
      advance(loaded.world); assert.notEqual(loaded.world.character.intent, 'gather', '到着後の不足は既存判定に任せる');
    }
  }
});

test('旧31の光渡し対象・受取光・実績も初期化せず移行する（CHECK-08/73）', () => {
  const previous = arriveToShareLight(flowerLightGarden({ bank: .09 })); previous.simulationVersion = 31; previous.stats.lightGifts = 7;
  const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
  const loaded = loadWorld(storage); assert.equal(loaded.migratedFrom, 31); assertLegacyFieldsEqual(loaded.world, upgraded(previous));
  assert.deepEqual(saveWorld(loaded.world, storage), { ok: true }); assert.equal(storage.getItem(BACKUP_KEY), raw);
});

test('一歩の前後・残待ちと旧採取工程からの保存再開が実環境更新をまたいで一致する（CHECK-08/73）', () => {
  const initial = tramplingGarden(); initial.character.target = { x: 13, y: 10 };
  initial.character.path = [11, 12, 13].map(x => ({ x, y: 10 }));
  for (const x of [12, 13]) Object.assign(tileAt(initial, x, 10), { litter: .03, fertility: .9999 });
  const states = [0, 1, 2, 4, 7].map(count => { const world = structuredClone(initial); stepWorld(world, count); return world; });
  for (const stage of ['walk', 'gather', 'carry', 'build']) states.push(loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(oldPlan(stage)) })).world);
  for (const state of states) {
    const direct = structuredClone(state); stepWorld(direct, 100);
    const storage = memoryStorage(); assert.deepEqual(saveWorld(state, storage), { ok: true });
    const resumed = loadWorld(storage); assert.equal(resumed.migratedFrom, undefined); assert.deepEqual(resumed.world, state);
    stepWorld(resumed.world, 100); assert.deepEqual(resumed.world, direct); assert.deepEqual(validateWorld(direct), { ok: true });
  }
});

test('旧31の地面破損を補正せず拒否し、正常予備と未来版の原文を保護する（CHECK-08/73）', () => {
  const previous = oldPlan('walk'), backup = JSON.stringify(previous), expected = upgraded(previous);
  for (const mutate of [w => { tileAt(w, 11, 10).litter = -.001; },
    w => { tileAt(w, 11, 10).litter = 1.001; }, w => { tileAt(w, 11, 10).fertility = 1.001; }]) {
    const bad = structuredClone(previous); mutate(bad); const raw = JSON.stringify(bad);
    assert.equal(loadWorld(memoryStorage({ [SAVE_KEY]: raw })).world, null);
    const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
    assert.equal(loaded.source, 'backup'); assert.deepEqual(loaded.world, expected); assert.equal(storage.getItem(SAVE_KEY), raw);
  }
  const raw = JSON.stringify({ ...previous, simulationVersion: SIMULATION_VERSION + 1 });
  const storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup }), loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, expected); assert.equal(saveWorld(loaded.world, storage).ok, false);
  assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(storage.getItem(BACKUP_KEY), backup);
});
