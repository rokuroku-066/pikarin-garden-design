import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { stepWorld } from '../../src/simulation/world.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { leafDriftGarden } from '../support/leaf-drift-fixtures.js';

test('旧33の葉/運搬計画/乱数/未知項目を版以外保ち、元原文を予備へ残す（CHECK-08/78）', () => {
  assert.equal(SIMULATION_VERSION, 34);
  for (const gathering of [false, true]) for (const source of ['primary', 'backup']) {
    const legacy = leafDriftGarden({ version: 33, gathering });
    legacy.extra = { retained: ['葉の履歴を推測しない', { count: 7 }] };
    const raw = JSON.stringify(legacy, null, 1);
    const storage = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw }
      : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
    const loaded = loadWorld(storage), expected = { ...structuredClone(legacy), simulationVersion: 34 };
    assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 33);
    assert.deepEqual(loaded.world, expected); assert.deepEqual(validateWorld(loaded.world), { ok: true });
    assert.deepEqual(saveWorld(loaded.world, storage), { ok: true });
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    stepWorld(loaded.world, 400); stepWorld(expected, 400);
    assert.deepEqual(loaded.world, expected); assert.deepEqual(validateWorld(expected), { ok: true });
  }
});

test('流出直前/直後と雨停止からの再開が全状態/RNG一致する（CHECK-08/78）', () => {
  const world = leafDriftGarden({ gathering: true }), stages = [structuredClone(world)];
  stepWorld(world); stages.push(structuredClone(world));
  stepWorld(world, 39); stages.push(structuredClone(world));
  world.weather = 'rain'; stages.push(structuredClone(world));
  for (const state of stages) {
    const direct = structuredClone(state), storage = memoryStorage();
    assert.deepEqual(saveWorld(state, storage), { ok: true });
    const loaded = loadWorld(storage); assert.deepEqual(loaded.world, state);
    stepWorld(direct, 1200); stepWorld(loaded.world, 1200);
    assert.deepEqual(loaded.world, direct); assert.deepEqual(validateWorld(direct), { ok: true });
  }
});

test('破損した旧33を補正せず、正常予備と未来版の原文を保護する（CHECK-08/78）', () => {
  const legacy = leafDriftGarden({ version: 33 }), backup = JSON.stringify(legacy);
  const malformed = structuredClone(legacy); malformed.tiles[0].litter = 1.01;
  const raw = JSON.stringify(malformed), storage = memoryStorage({ [SAVE_KEY]: raw, [BACKUP_KEY]: backup });
  const loaded = loadWorld(storage); assert.equal(loaded.source, 'backup');
  assert.equal(storage.getItem(SAVE_KEY), raw); assert.equal(loaded.migratedFrom, 33);
  const future = JSON.stringify({ ...legacy, simulationVersion: 35 });
  const blocked = memoryStorage({ [SAVE_KEY]: future, [BACKUP_KEY]: backup });
  const recover = loadWorld(blocked); assert.ok(recover.world);
  assert.equal(saveWorld(recover.world, blocked).ok, false); assert.equal(blocked.getItem(SAVE_KEY), future);
});
