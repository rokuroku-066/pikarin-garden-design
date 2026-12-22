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
    [3, SIMULATION_VERSION], [5, SIMULATION_VERSION], [4, SIMULATION_VERSION - 1], [4, SIMULATION_VERSION + 1],
  ]) {
    const world = { ...current, version, simulationVersion };
    assert.equal(validateWorld(world).ok, false);
    const backup = new Blob([JSON.stringify({ world, photos: [] })]);
    await assert.rejects(decodeBackup(backup), /対応外/);
  }
});

// 世界と写真の変更は取引の完了時にまとめて反映し、中断したら両方とも破棄する。
function sessionWithRecords(t, records, fail = () => false) {
  const stores = { worlds: records, photos: new Map() };
  function request(result) {
    const pending = { result };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  }
  const database = {
    close() {},
    transaction(names, mode) {
      const pending = new Map(names.map(name => [name, new Map(stores[name])]));
      const transaction = {
        objectStore(name) {
          const data = pending.get(name);
          return {
            get: key => request(structuredClone(data.get(key))),
            getAll: () => request(structuredClone([...data.values()])),
            getAllKeys: () => request([...data.keys()]),
            delete: key => data.delete(key),
            clear() {
              if (fail('clear')) throw new DOMException('削除できません', 'UnknownError');
              data.clear();
            },
            put(value, key) {
              if (key !== 'writer' && fail('put')) throw new DOMException('満杯', 'QuotaExceededError');
              data.set(key, structuredClone(value));
            },
          };
        },
        abort() { clearImmediate(completed); this.onabort(); },
      };
      const completed = setImmediate(() => {
        if (mode === 'readwrite') {
          for (const [name, data] of pending) {
            stores[name].clear();
            for (const [key, value] of data) stores[name].set(key, value);
          }
        }
        transaction.oncomplete();
      });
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
  const file = data => new Blob([JSON.stringify(data)]);
  const restored = await decodeBackup(file({ world, photos: [] }));
  assert.deepEqual(restored.world, current);
  assert.equal(restored.world.personality, restored.world.characters[0].personality);
  for (const data of [world, { world }, { world, photos: null }]) {
    await assert.rejects(decodeBackup(file(data)));
  }
  world.character = { ...world.character, energy: 0 };
  await assert.rejects(decodeBackup(file({ world, photos: [] })), /先頭個体/);
});

for (const [source, name] of [['primary', '主保存'], ['backup', '予備']]) {
  test('IndexedDBの' + name + 'から庭を再開し、同じ庭をバックアップから復元できる', async t => {
    const current = createWorld();
    const original = snapshot(current);
    const records = new Map([[source, original]]);
    if (source === 'backup') records.set('primary', { ...original, world: { ...original.world, rngState: -1 } });
    const session = sessionWithRecords(t, records);
    const restored = await session.open();
    assert.equal(restored.source, source);
    assert.equal(restored.readOnly, false);
    assert.equal(restored.error, null);
    assert.deepEqual(restored.world, current);
    assert.deepEqual(records.get('primary').world, current);
    assert.equal(records.get('primary').generation, original.generation + 1);
    assert.deepEqual(records.get('backup'), original);
    const restoredBackup = await decodeBackup(await session.exportBackup(restored.world));
    assert.deepEqual(restoredBackup.world, current);
    stepWorld(restored.world, 5);
    assert.equal((await session.save(restored.world)).ok, true);
    assert.deepEqual(records.get('primary').world, restored.world);
    assert.deepEqual(records.get('backup').world, current);
  });
}

for (const simulationVersion of [SIMULATION_VERSION - 1, SIMULATION_VERSION + 1]) {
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
  const old = snapshot({ ...createWorld(), simulationVersion: SIMULATION_VERSION - 1 });
  const records = new Map([['primary', old], ['backup', old]]);
  const session = sessionWithRecords(t, records);
  const result = await session.open();
  assert.equal(result.world, null);
  assert.match(result.error, /対応外の版.*保存データの管理/);
  const file = new Blob([JSON.stringify({ world: old.world, photos: [] })]);
  assert.equal((await session.importBackup(file)).ok, false);
  assert.deepEqual(records.get('primary'), old);
  assert.deepEqual(records.get('backup'), old);
});

for (const key of ['primary', 'backup']) {
  test('対応外の版が' + (key === 'primary' ? '主保存' : '予備') + 'にあり、もう一方も破損していれば両方を保護する', async t => {
    const current = createWorld();
    const unsupported = snapshot({ ...current, simulationVersion: SIMULATION_VERSION - 1 });
    const broken = snapshot({ ...current, rngState: -1 });
    const primary = key === 'primary' ? unsupported : broken;
    const backup = key === 'backup' ? unsupported : broken;
    const records = new Map([['primary', primary], ['backup', backup]]);
    const session = sessionWithRecords(t, records);
    const result = await session.open();
    assert.equal(result.world, null);
    assert.match(result.error, /対応外の版.*保存データの管理/);
    assert.equal((await session.save(current)).ok, false);
    assert.deepEqual(records.get('primary'), primary);
    assert.deepEqual(records.get('backup'), backup);
  });
}

test('管理画面のリセットで主保存・予備・写真を削除し、離席時に元の庭を書き戻さない', async t => {
  const world = createWorld();
  const records = new Map([['primary', snapshot(world)], ['backup', snapshot(world)], ['other', 'keep']]);
  const session = sessionWithRecords(t, records);
  assert.equal((await session.open({ manage: true })).error, null);
  assert.equal((await session.savePhoto('spring', new Blob(['庭']))).ok, true);
  assert.deepEqual(await session.reset(), { ok: true });
  assert.equal((await session.save(world, { away: true })).ok, false);
  assert.deepEqual(records, new Map([['other', 'keep']]));
  assert.equal(await session.loadPhoto('spring'), null);
});

test('写真の削除でリセットが失敗したら主保存と予備も残し、再試行でまとめて削除する', async t => {
  const world = createWorld();
  const primary = snapshot({ ...world, rngState: -1 }), backup = snapshot(world);
  const records = new Map([['primary', primary], ['backup', backup]]);
  let denied = true;
  const session = sessionWithRecords(t, records, operation => denied && operation === 'clear');
  assert.equal((await session.open({ manage: true })).error, null);
  assert.equal((await session.savePhoto('summer', new Blob(['夏の庭']))).ok, true);
  const failed = await session.reset();
  assert.equal(failed.ok, false);
  assert.match(failed.error, /リセットできませんでした/);
  assert.deepEqual(records.get('primary'), primary);
  assert.deepEqual(records.get('backup'), backup);
  assert.equal(await (await session.loadPhoto('summer')).text(), '夏の庭');
  denied = false;
  assert.deepEqual(await session.reset(), { ok: true });
  assert.equal(records.size, 0);
  assert.equal(await session.loadPhoto('summer'), null);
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
