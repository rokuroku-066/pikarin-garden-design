import { waitUntil } from '../support/wait-until.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

// 当時の親子や雨宿りの出会いを同じ時刻まで再現し、ブラウザでは現行版に移行して続きを見る。
export function gardenAtVersion50(tick, config) {
  const world = createWorld(config);
  world.simulationVersion = 50;
  return stepWorld(world, tick);
}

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
      store.put({ world, generation: 1, savedAt: now, paidThrough: now, awayAt: null,
        flowers: world.flowers.filter(flower => flower.phase === 'bloom').length }, 'primary');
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

export async function savedWorld(page, { away = false } = {}) {
  let snapshot;
  await waitUntil(async () => {
    snapshot = await readGarden(page);
    return snapshot?.world && (!away || snapshot.awayAt !== null);
  }, '庭の保存が完了しません。');
  return snapshot.world;
}
