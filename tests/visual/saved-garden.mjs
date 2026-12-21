import { waitUntil } from '../support/wait-until.js';

// 製品の初期化より先に同一オリジンの隔離 DB に試料を用意する。
export async function openStoragePage(page, origin) {
  const url = origin + '/test-storage';
  await page.route(url, route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
  }), { times: 1 });
  await page.goto(url);
}

export async function seedGarden(page, origin, world) {
  await openStoragePage(page, origin);
  await page.evaluate(async world => {
    const { openGardenDatabase, transact } = await import('/src/persistence/database.js');
    const database = await openGardenDatabase();
    const now = Date.now();
    await transact(database, ['worlds'], 'readwrite', store => {
      store.put({ world, generation: 1, savedAt: now }, 'primary');
    });
    database.close();
  }, world);
}

export async function readGarden(page, key = 'primary') {
  return page.evaluate(async key => {
    const { openGardenDatabase, requested, transact } = await import('/src/persistence/database.js');
    const database = await openGardenDatabase();
    const saved = await transact(database, ['worlds'], 'readonly', store => requested(store.get(key)));
    database.close();
    return saved;
  }, key);
}

export async function savedWorld(page, afterGeneration = 0) {
  let snapshot;
  await waitUntil(async () => {
    snapshot = await readGarden(page);
    return snapshot?.world && snapshot.generation > afterGeneration;
  }, '庭の保存が完了しません。');
  return snapshot.world;
}

export async function saveOnLeave(page) {
  const { generation } = await readGarden(page);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  return savedWorld(page, generation);
}
