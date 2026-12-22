import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { decodeBackup } from '../../src/persistence/backup.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createGardenSession } from '../../src/persistence/session.js';

test('対応外の保存とバックアップをv4の庭として開かない', async () => {
  const current = createWorld();
  assert.equal(current.version, 4);
  assert.equal(current.simulationVersion, 64);
  for (const [version, simulationVersion] of [
    [1, 43], [2, 52], [3, 62], [3, SIMULATION_VERSION], [5, SIMULATION_VERSION], [4, 50], [4, SIMULATION_VERSION + 1],
  ]) {
    const world = { ...current, version, simulationVersion };
    assert.equal(validateWorld(world).ok, false);
    for (const data of [world, { world, photos: [] }]) {
      await assert.rejects(decodeBackup(new Blob([JSON.stringify(data)])), /対応外/);
    }
  }
});

// Node には IndexedDB がないため、写真のない保存先で書き込みの失敗も再現する。
function sessionWithRecords(t, records, full = () => false) {
  function request(result) {
    const pending = { result };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  }
  const database = {
    close() {},
    transaction() {
      const store = {
        get: key => request(structuredClone(records.get(key))),
        getAll: () => request([]), getAllKeys: () => request([]),
        delete: key => records.delete(key),
        put(value, key) {
          if (full() && key !== 'writer') throw new DOMException('満杯', 'QuotaExceededError');
          records.set(key, structuredClone(value));
        },
      };
      const transaction = {
        objectStore: () => store,
        abort() { clearImmediate(completed); this.onabort(); },
      };
      const completed = setImmediate(() => transaction.oncomplete());
      return transaction;
    },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => request(database) } });
  const session = createGardenSession();
  t.after(async () => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else delete globalThis.indexedDB;
    await session.close();
  });
  return session;
}

function snapshot(world) {
  return { generation: 1, savedAt: Date.now(), world };
}

test('現行バックアップは先頭個体の参照を復元し、破損は補正せず拒否する', async () => {
  const current = createWorld();
  const world = { ...current };
  for (const data of [world, { world, photos: [] }]) {
    const restored = await decodeBackup(new Blob([JSON.stringify(data)]));
    assert.deepEqual(restored.world, current);
    assert.equal(restored.world.personality, restored.world.characters[0].personality);
  }
  world.character = { ...world.character, energy: 0 };
  await assert.rejects(decodeBackup(new Blob([JSON.stringify(world)])), /先頭個体/);
});

for (const [source, name] of [['primary', '主保存'], ['backup', '予備']]) {
  for (const version of [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, SIMULATION_VERSION]) test('IndexedDBの' + name + 'から計算版' + version + 'のまま庭を再開する', async t => {
    const current = createWorld();
    current.simulationVersion = version;
    const original = snapshot(current);
    const records = new Map([[source, original]]);
    if (source === 'backup') records.set('primary', { ...original, world: { ...original.world, rngState: -1 } });
    const session = sessionWithRecords(t, records);
    const restored = await session.open();
    assert.equal(restored.source, source);
    assert.deepEqual(restored.world, current);
    assert.deepEqual(records.get('primary').world, current);
    assert.deepEqual(records.get('backup'), original);
    const restoredBackup = await decodeBackup(await session.exportBackup(restored.world));
    assert.deepEqual(restoredBackup.world, current);
  });
}

for (const simulationVersion of [47, 48, 49, 50, SIMULATION_VERSION + 1]) {
  test('IndexedDBの主保存が計算版' + simulationVersion + 'なら予備を閲覧専用で開き、どちらも上書きしない', async t => {
    const current = createWorld(), backup = snapshot(current);
    const primary = { ...backup, generation: 2, world: { ...current, simulationVersion } };
    const records = new Map([['primary', primary], ['backup', backup]]);
    const session = sessionWithRecords(t, records);
    const restored = await session.open();
    assert.equal(restored.readOnly, true);
    assert.equal(restored.source, 'backup');
    assert.deepEqual(restored.world, current);
    assert.equal((await session.save(restored.world)).ok, false);
    assert.deepEqual(records.get('primary'), primary);
    assert.deepEqual(records.get('backup'), backup);
  });
}

test('対応外の庭しかないときは新規開始を止め、復元を試しても保存内容を変えない', async t => {
  const old = snapshot({ ...createWorld(), simulationVersion: 50 });
  const records = new Map([['primary', old], ['backup', old]]);
  const session = sessionWithRecords(t, records);
  const result = await session.open();
  assert.equal(result.world, null);
  assert.match(result.error, /復元できません/);
  const file = new Blob([JSON.stringify({ world: old.world, photos: [] })]);
  assert.equal((await session.importBackup(file)).ok, false);
  assert.deepEqual(records.get('primary'), old);
  assert.deepEqual(records.get('backup'), old);
});

test('再開時の書き込みが容量不足でも手動書き出しでき、再試行で保存できる', async t => {
  const world = createWorld({ seed: '容量不足から復旧' });
  const original = snapshot(world);
  const records = new Map([['primary', original]]);
  let full = true;
  const session = sessionWithRecords(t, records, () => full);

  const resumed = await session.open();
  assert.match(resumed.saveError, /保存できませんでした/);
  assert.deepEqual(resumed.world, world);
  stepWorld(resumed.world, 5);
  const backup = await session.exportBackup(resumed.world);
  assert.deepEqual(JSON.parse(await backup.text()).world, resumed.world);
  assert.deepEqual(records.get('primary'), original);
  const expected = structuredClone(resumed.world);
  full = false;
  const results = await Promise.all([session.save(resumed.world), session.save(resumed.world)]);
  assert(results.every(result => result.ok));
  assert.deepEqual(resumed.world, expected);
  assert.deepEqual(records.get('primary').world, expected);
});

test('長い離席から戻っても世界の時刻、植物、乱数と交流の記録は変わらない', async t => {
  const world = stepWorld(createWorld({ seed: 'そのままの庭' }), 500);
  const original = { ...snapshot(world), savedAt: Date.now() - 24 * 3600000 };
  const records = new Map([['primary', original]]);
  const session = sessionWithRecords(t, records);
  const resumed = await session.open();
  assert.deepEqual(resumed.world, world);
  assert.deepEqual(records.get('primary').world, world);
  assert.deepEqual(Object.keys(records.get('primary')).sort(), ['generation', 'savedAt', 'world']);
  assert.deepEqual(records.get('backup'), original);
});
