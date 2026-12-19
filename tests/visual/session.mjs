import assert from 'node:assert/strict';
import { openStoragePage, readGarden } from './saved-garden.mjs';

export async function sessionCase(browser, origin) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const other = await context.newPage();
    // UI とは別に、同じブラウザ内の二つの実タブで取引と更新権を確かめる。
    await Promise.all([page, other].map(tab => openStoragePage(tab, origin)));
    const before = await page.evaluate(async () => {
      const { createGardenSession } = await import('/src/persistence/session.js');
      const { requested, transact } = await import('/src/persistence/database.js');
      const SAVE_KEY = 'pikarin-garden.v1.world';
      const BACKUP_KEY = 'pikarin-garden.v1.backup';
      const { createWorld } = await import('/src/simulation/world.js');
      const old = createWorld({ seed: '移行元' });
      old.version = 1;
      old.simulationVersion = 43;
      delete old.social;
      delete old.progress;
      delete old.records;
      localStorage.setItem(SAVE_KEY, '{broken');
      localStorage.setItem(BACKUP_KEY, JSON.stringify(old));
      const request = indexedDB.open('pikarin-garden.v2', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('worlds');
      const oldDatabase = await requested(request);
      await transact(oldDatabase, ['worlds'], 'readwrite', store => {
        store.put({ world: { version: 2, simulationVersion: 46 } }, 'primary');
      });
      const session = createGardenSession();
      window.testSession = session;
      const opened = await session.open();
      if (opened.world || opened.error) throw new Error('旧保存があると新しい庭を始められません。');
      window.testWorld = createWorld({ seed: '新規開始' });
      const saved = await session.save(window.testWorld);
      if (!saved.ok) throw new Error(saved.error);
      const oldSave = await transact(oldDatabase, ['worlds'], 'readonly', store => requested(store.get('primary')));
      oldDatabase.close();
      return { source: opened.source, readOnly: opened.readOnly, absence: opened.absence,
        unchanged: oldSave?.world.version === 2 && localStorage.getItem(BACKUP_KEY) === JSON.stringify(old) };
    });
    assert.deepEqual(before, { source: null, readOnly: false, absence: 0, unchanged: true });
    const otherTab = await other.evaluate(async () => {
      const { createGardenSession } = await import('/src/persistence/session.js');
      const session = createGardenSession();
      const { world, readOnly } = await session.open();
      const write = await session.save(world);
      const reset = await session.reset();
      await session.close();
      return { readOnly, write: write.ok, reset: reset.ok };
    });
    assert.deepEqual(otherTab, { readOnly: true, write: false, reset: false });

    const first = await readGarden(page);
    const failed = await page.evaluate(async () => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (item, key) {
        if (key === 'primary' || this.name === 'photos') throw new DOMException('満杯', 'QuotaExceededError');
        return put.call(this, item, key);
      };
      try {
        const save = await window.testSession.save(window.testWorld);
        const photo = await window.testSession.savePhoto('満杯', new Blob(['photo'], { type: 'image/png' }));
        return [save.ok, photo.ok];
      } finally { IDBObjectStore.prototype.put = put; }
    });
    assert.deepEqual(failed, [false, false]);
    assert.deepEqual(await readGarden(page), first);
    assert.equal(await readGarden(page, 'backup'), undefined, '主保存に失敗した取引では予備も変化しない');

    const resumed = await page.evaluate(async () => {
      const { testSession: session, testWorld: world } = window;
      const now = Date.now();
      Date.now = () => now;
      const start = BigInt(world.progress.balance);
      const blooms = world.flowers.filter(flower => flower.phase === 'bloom').length;
      await Promise.all([session.save(world, { away: true }), session.save(world, { away: true })]);
      Date.now = () => now + 8 * 3600000;
      const reloaded = await session.resume(world);
      if (!reloaded.world) throw new Error(reloaded.error);
      await session.save(reloaded.world, { away: true });
      const again = await session.resume(reloaded.world);
      await session.close();
      return { expected: Math.floor((20 + blooms) * 8 / 10), reward: reloaded.absence, second: again.absence,
        tick: again.world.tick, rng: again.world.rngState, delta: Number(BigInt(again.world.progress.balance) - start) };
    });
    assert.equal(resumed.reward, resumed.expected);
    assert.equal(resumed.second, 0);
    assert.equal(resumed.delta, resumed.reward * 1000000);
    assert.equal(resumed.tick, first.world.tick);
    assert.equal(resumed.rng, first.world.rngState);

    const recovered = await page.evaluate(async () => {
      const { createGardenSession } = await import('/src/persistence/session.js');
      const { openGardenDatabase, transact } = await import('/src/persistence/database.js');
      const db = await openGardenDatabase();
      const breakSave = (...keys) => transact(db, ['worlds'], 'readwrite', store => {
        for (const key of keys) store.put({ broken: true }, key);
      });
      await breakSave('primary');
      const recovery = createGardenSession();
      const restored = await recovery.open();
      const image = new Blob(['写真の内容'], { type: 'image/png' });
      await recovery.savePhoto('photo', image);
      const file = await recovery.exportBackup();
      await recovery.close();
      await breakSave('primary', 'backup');
      const blocked = createGardenSession();
      const failed = await blocked.open();
      const raw = JSON.parse(await (await blocked.exportBackup()).text());
      const invalid = await blocked.importBackup(new Blob(['{}']));
      const result = await blocked.importBackup(file);
      await blocked.close();
      const reopened = createGardenSession();
      const imported = await reopened.open();
      const photo = await reopened.loadPhoto('photo');
      await reopened.reset();
      const cleared = await reopened.loadPhoto('photo');
      await reopened.close();
      db.close();
      return { source: restored.source, blocked: !failed.world && !!failed.error, exported: raw.recovery.primary.broken,
        invalid: invalid.ok, imported: result.ok, unchanged: JSON.stringify(imported.world) === JSON.stringify(restored.world),
        picture: await photo?.text(), cleared };
    });
    assert.deepEqual(recovered, { source: 'backup', blocked: true, exported: true,
      invalid: false, imported: true, unchanged: true, picture: '写真の内容', cleared: null });
    return { before, otherTab, resumed, recovered };
  } finally { await context.close(); }
}
