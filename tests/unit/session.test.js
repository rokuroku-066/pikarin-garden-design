import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { decodeBackup } from '../../src/persistence/backup.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { absenceLight, createGardenSession } from '../../src/persistence/session.js';

test('対応外の保存とバックアップをv3の庭として開かない', async () => {
  const current = createWorld();
  assert.equal(current.version, 3);
  assert.equal(current.simulationVersion, 51);
  for (const [version, simulationVersion] of [
    [1, 43], [2, 44], [2, 45], [2, 46], [2, 47], [2, 48], [2, 49], [2, 50],
    [3, 46], [3, 52], [4, 47], [4, 48], [4, 49], [4, 50],
  ]) {
    const world = { ...current, version, simulationVersion };
    assert.equal(validateWorld(world).ok, false);
    for (const data of [world, { world, photos: [] }]) {
      await assert.rejects(decodeBackup(new Blob([JSON.stringify(data)])), /対応外/);
    }
  }
});

test('不在報酬は実経過を12時間で打ち切り、端数切捨て・逆行・支給済み時間を処理する', () => {
  const hour = 3600000;
  const snapshot = { savedAt: hour, awayAt: hour, paidThrough: hour, flowers: 20 };
  assert.equal(absenceLight(snapshot, 9 * hour), 32);
  assert.equal(absenceLight(snapshot, 99 * hour), 48);
  assert.equal(absenceLight(snapshot, hour - 1), 0);
  assert.equal(absenceLight(snapshot, hour * 1.25 - 1), 0);
  assert.equal(absenceLight(snapshot, hour * 1.25), 1);
  snapshot.paidThrough = hour * 9;
  assert.equal(absenceLight(snapshot, hour * 9), 0);
  assert.equal(absenceLight(snapshot, hour * 10), 4);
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

function oldSnapshot(current, simulationVersion) {
  const savedAt = Date.now();
  const flowers = current.flowers.filter(flower => flower.phase === 'bloom').length;
  return { generation: 1, savedAt, paidThrough: savedAt, awayAt: null, flowers,
    world: { ...current, simulationVersion } };
}

for (const simulationVersion of [47, 48, 49, 50]) {
  test(`v3の計算版${simulationVersion}のバックアップは先頭個体の参照を復元し、破損は補正せず拒否する`, async () => {
    const current = createWorld();
    const world = { ...current, simulationVersion };
    for (const data of [world, { world, photos: [] }]) {
      const restored = await decodeBackup(new Blob([JSON.stringify(data)]));
      assert.deepEqual(restored.world, current);
      assert.equal(restored.world.personality, restored.world.characters[0].personality);
    }
    world.character = { ...world.character, energy: 0 };
    await assert.rejects(decodeBackup(new Blob([JSON.stringify(world)])), /先頭個体/);
  });

  for (const [source, name] of [['primary', '主保存'], ['backup', '予備']]) {
    test(`IndexedDBの計算版${simulationVersion}を${name}から再開し、計算版51に移行する`, async t => {
      const current = createWorld(), original = oldSnapshot(current, simulationVersion);
      const records = new Map([[source, original]]);
      if (source === 'backup') records.set('primary', { ...original, world: { ...original.world, rngState: -1 } });
      const session = sessionWithRecords(t, records);
      const restored = await session.open();
      assert.equal(restored.source, source);
      assert.deepEqual(restored.world, current);
      assert.deepEqual(records.get('primary').world, current);
      assert.deepEqual(records.get('backup'), original);
    });
  }
}

for (const simulationVersion of [46, 52]) {
  test('IndexedDBの主保存が計算版' + simulationVersion + 'なら予備を閲覧専用で開き、どちらも上書きしない', async t => {
    const current = createWorld(), backup = oldSnapshot(current, 50);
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

test('再開時の書き込みが容量不足でも手動書き出しでき、再試行の成功時だけ不在報酬を使える', async t => {
  const world = createWorld({ seed: '容量不足から復旧' });
  const savedAt = Date.now() - 14 * 3600000;
  const flowers = world.flowers.filter(flower => flower.phase === 'bloom').length;
  const original = { generation: 1, savedAt, paidThrough: savedAt, awayAt: savedAt, flowers, world };
  const records = new Map([['primary', original]]);
  let full = true;
  const session = sessionWithRecords(t, records, () => full);

  const resumed = await session.open();
  assert.match(resumed.saveError, /保存できませんでした/);
  assert.equal(resumed.absence, 0);
  assert.deepEqual(resumed.world, world);
  stepWorld(resumed.world, 5);
  const backup = await session.exportBackup(resumed.world);
  assert.deepEqual(JSON.parse(await backup.text()).world, resumed.world);
  assert.deepEqual(records.get('primary'), original);
  const balance = BigInt(resumed.world.progress.balance);
  const reward = BigInt(absenceLight(original, Date.now())) * 1000000n;
  full = false;
  const results = await Promise.all([session.save(resumed.world), session.save(resumed.world)]);
  assert(results.every(result => result.ok));
  assert.equal(BigInt(resumed.world.progress.balance), balance + reward);
  assert.deepEqual(records.get('primary').world, resumed.world);
  assert.equal(absenceLight(records.get('primary'), Date.now()), 0);
});
