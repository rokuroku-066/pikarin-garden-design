import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { migrateWorld } from '../../src/persistence/backup.js';
import { validateLegacyWorld, validateWorld } from '../../src/persistence/storage.js';
import { absenceLight, createGardenSession } from '../../src/persistence/session.js';

test('v1/43 の途中の作業、乱数、植物と日記を保持し、確認できる開花だけを反映する', () => {
  const original = createWorld({ seed: '旧庭' });
  stepWorld(original, 5);
  original.version = 1;
  original.simulationVersion = 43;
  delete original.progress;
  delete original.records;
  delete original.social;
  original.diary = original.diary.map(({ tick, type, text }) => ({ tick, type, text }));
  for (const flower of original.flowers) {
    delete flower.heritage.color;
    delete flower.heritage.bloomTime;
    delete flower.heritage.retention;
    delete flower.bloomed;
  }
  delete original.flowers[0].heritage;
  original.flowers[0].phase = 'bloom';
  assert(validateLegacyWorld(original).ok);
  assert(!validateWorld(original).ok);
  const before = structuredClone(original);
  const migrated = migrateWorld(original);
  assert.deepEqual(original, before);
  assert.deepEqual(migrateWorld(original), migrated);
  assert.deepEqual(validateWorld(migrated), { ok: true });
  for (const key of ['id', 'tick', 'rngState', 'character', 'nest', 'trees', 'tiles']) {
    assert.deepEqual(migrated[key], before[key], key);
  }
  assert.equal(migrated.flowers[0].heritage.family, 0);
  assert(migrated.progress.unlocked.bloom);
  assert.equal(migrated.progress.balance, '20000000');
  assert.equal(migrated.progress.lastAbsence, null);
  assert.deepEqual(migrated.records.memories, []);
  assert.deepEqual(migrated.diary.map(({ tick, type, text }) => ({ tick, type, text })), original.diary);
  for (const bad of [{ version: 2 }, { simulationVersion: 42 }, { trees: null }]) {
    assert.throws(() => migrateWorld({ ...original, ...bad }));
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

test('再開時の書き込みが容量不足でも手動書き出しでき、再試行の成功時だけ不在報酬を使える', async t => {
  const world = createWorld({ seed: '容量不足から復旧' });
  const savedAt = Date.now() - 14 * 3600000;
  const flowers = world.flowers.filter(flower => flower.phase === 'bloom').length;
  const original = { generation: 1, savedAt, paidThrough: savedAt, awayAt: savedAt, flowers, world };
  const records = new Map([['primary', original]]);
  let full = true;

  // Node には IndexedDB がないため、写真のない保存先で書き込みだけ失敗させる。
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
          if (full && key !== 'writer') throw new DOMException('満杯', 'QuotaExceededError');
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
