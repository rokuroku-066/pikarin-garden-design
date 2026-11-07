import { assertLegacyFieldsEqual } from '../support/generation-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { hungrySunbath, memoryStorage } from '../support/sunbath-hunger-fixtures.js';

test('旧34の日光浴/歩行/所持中と追加項目を版だけ移行し、主原文を初回予備へ保護する', () => {
  for (const overrides of [
    {},
    { action: 'walk', intent: 'sunbathe', target: { x: 12, y: 10 },
      path: [{ x: 11, y: 10 }, { x: 12, y: 10 }], hunger: 30, actionTicks: 0 },
    { action: 'eat', intent: 'carry', carrying: 'fruit', carryingFrom: { x: 11, y: 10 }, actionTicks: 7 },
  ]) {
    const old = hungrySunbath(overrides); old.simulationVersion = 34;
    old.extraField = { marker: '旧保存にあった追加情報', values: [1, 2] };
    const raw = JSON.stringify(old), store = memoryStorage([[SAVE_KEY, raw]]);
    const loaded = loadWorld(store);
    assert.ok(loaded.world);
    assertLegacyFieldsEqual(loaded.world, { ...old, simulationVersion: SIMULATION_VERSION });
    assert.equal(store.data.get(SAVE_KEY), raw);
    assert.ok(saveWorld(loaded.world, store).ok);
    assert.equal(store.data.get(BACKUP_KEY), raw);
    assert.deepEqual(loadWorld(store).world, loaded.world);
    const backupOnly = memoryStorage([[BACKUP_KEY, raw]]);
    assert.deepEqual(loadWorld(backupOnly).world, loaded.world);
  }
});

test('再選択前・採食歩行・採取・運搬・食事中の保存再開が全状態と乱数まで一致する', () => {
  const world = hungrySunbath(), states = new Map([['before', structuredClone(world)]]);
  for (let i = 0; i < 400; i++) {
    stepWorld(world);
    const c = world.character, key = `${c.intent}/${c.action}`;
    if (['forage/walk', 'forage/forage', 'carry/carry', 'carry/eat'].includes(key) && !states.has(key)) {
      states.set(key, structuredClone(world));
    }
  }
  assert.ok(world.stats.meals > 0);
  assert.equal(states.size, 5, '実際の採取・運搬・食事の工程を通る');
  for (const [key, state] of states) {
    assert.deepEqual(validateWorld(state), { ok: true }, key);
    const store = memoryStorage(); assert.ok(saveWorld(state, store).ok);
    const resumed = loadWorld(store).world;
    assert.deepEqual(resumed, state);
    stepWorld(state, 240); stepWorld(resumed, 240);
    assert.deepEqual(resumed, state, key);
  }
});

test('破損した旧34は読込で補正せず、未来版は保存時も上書きを拒否する', () => {
  const malformed = hungrySunbath(); malformed.simulationVersion = 34;
  malformed.character.hunger = -1;
  const future = hungrySunbath(); future.simulationVersion = SIMULATION_VERSION + 1;
  for (const world of [malformed, future]) {
    const raw = JSON.stringify(world), store = memoryStorage([[SAVE_KEY, raw]]);
    const loaded = loadWorld(store);
    assert.equal(loaded.world, null);
    assert.ok(loaded.error);
    if (world === future) assert.equal(saveWorld(hungrySunbath(), store).ok, false);
    assert.equal(store.data.get(SAVE_KEY), raw);
    assert.equal(store.data.has(BACKUP_KEY), false);
  }
});
