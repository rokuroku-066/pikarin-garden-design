import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { waitUntil } from '../support/wait-until.js';
import { openStoragePage, readGarden, savedWorld, seedGarden } from './saved-garden.mjs';

const OTHER_KEY = 'reset-check.unrelated';
const OTHER_VALUE = 'この保存は残す';

const OLD_KEY = 'pikarin-garden.v1.world';
const OLD_VALUE = JSON.stringify({ version: 1, simulationVersion: 43 });

async function openContext(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries({
      [OTHER_KEY]: OTHER_VALUE, [OLD_KEY]: OLD_VALUE,
    }).map(([name, value]) => ({ name, value })) }] },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, errors };
}

async function readyForSetup(page) {
  await page.waitForURL(url => url.pathname === '/', { waitUntil: 'load' });
  await page.locator('#start-button:enabled').waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await page.locator('#setup-panel').isVisible(), true);
  assert.equal(await page.locator('#observation-panel').isVisible(), false);
  assert.equal(await page.evaluate(() => document.body.classList.contains('observing')), false);
}

async function assertEmptySaves(page) {
  const values = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [OLD_KEY, OTHER_KEY]);
  assert.deepEqual(values, [OLD_VALUE, OTHER_VALUE], 'v3のリセットで旧版や無関係な保存に触れない');
  assert.equal(await readGarden(page), undefined);
  assert.equal(await readGarden(page, 'backup'), undefined);
}

async function confirmReset(page) {
  await page.locator('#delete-button').click();
  await page.locator('#confirm-delete').click();
}

/** 実ナビゲーションと、BFcache復帰イベントの制御確認は分けて記録する。 */
export async function resetNavigationCase(browser, origin, output) {
  const primary = createWorld({ seed: 'リセット前の庭' });
  stepWorld(primary, 5);
  const { context, page, errors } = await openContext(browser, origin);
  const checks = [];
  try {
    await seedGarden(page, origin, primary);
    await page.goto(`${origin}/?before-reset`, { waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')),
      '既存の庭を再開できません。');
    const initial = await savedWorld(page);
    assert.equal(initial.version, 3);
    assert.equal(initial.rngState, primary.rngState);
    const response = await page.goto(`${origin}/reset?from=address-bar#reset`, { waitUntil: 'load' });
    assert.equal(response.status(), 200, '/resetを直接開ける');
    await page.locator('#manage-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#export-button').isVisible(), true);
    await page.locator('#delete-button').click();
    await page.locator('#cancel-delete').click();
    assert.equal((await savedWorld(page)).config.seed, initial.config.seed, 'URLを開いて取り消しても庭が残る');
    const download = page.waitForEvent('download');
    await page.locator('#export-button').click();
    const file = await (await download).path();
    await confirmReset(page);
    await readyForSetup(page);
    assert.equal(page.url(), `${origin}/`, 'リセット完了時にquery/hashも含めて通常URLへ戻す');
    await assertEmptySaves(page);
    assert.equal(await page.locator('#seed').inputValue(), 'ぴかりんの庭');
    await page.screenshot({ path: resolve(output, 'reset-setup.png'), animations: 'disabled' });
    checks.push('観察中の主保存と予備を削除して既定の初期設定へ移動');

    await page.reload({ waitUntil: 'load' });
    await readyForSetup(page);
    await assertEmptySaves(page);
    await page.goBack({ waitUntil: 'load' });
    await readyForSetup(page);
    await assertEmptySaves(page);
    checks.push('再読込と戻る操作で旧世界を再開しない');

    await page.locator('#seed').fill('リセット後の新しい庭');
    await page.locator('#start-button').click();
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')),
      'リセット後の新世界を開始できません。');
    const first = await savedWorld(page);
    assert.equal(first.config.seed, 'リセット後の新しい庭');
    const initialTime = await page.locator('#world-time').textContent();
    await waitUntil(async () => await page.locator('#world-time').textContent() !== initialTime,
      '新しい庭の時刻が進みません。');
    await page.reload({ waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')),
      'リセット後の新世界を再開できません。');
    const resumed = await savedWorld(page);
    assert.equal(resumed.config.seed, 'リセット後の新しい庭');
    assert(resumed.tick > first.tick, '実際の再読み込みでも直前の進行を保存する');
    checks.push('新規開始した庭を保存・再開');

    // 実BFcacheの採用有無に依存せず、保持された旧mainが復活する分岐を直接確認する。
    const reloadedAfterRestore = page.waitForNavigation({ waitUntil: 'load' });
    await page.evaluate(async () => {
      const { openGardenDatabase, transact } = await import('/src/persistence/database.js');
      const database = await openGardenDatabase();
      await transact(database, ['worlds'], 'readwrite', store => store.clear());
      database.close();
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      window.dispatchEvent(new Event('pagehide'));
    });
    await reloadedAfterRestore;
    await readyForSetup(page);
    await assertEmptySaves(page);
    checks.push('制御したpageshow.persistedから再読込し旧世界を再保存しない');
    await page.goto(`${origin}/reset`);
    await page.locator('#manage-panel').waitFor({ state: 'visible' });
    await page.locator('#import-file').setInputFiles(file);
    await page.locator('#cancel-import').click();
    await assertEmptySaves(page);
    await page.locator('#import-file').setInputFiles(file);
    await page.locator('#confirm-import').click();
    await page.waitForURL(origin + '/');
    await page.locator('body.observing').waitFor({ state: 'attached' });
    const imported = await savedWorld(page);
    assert.equal(imported.id, initial.id);
    assert.equal(imported.config.seed, initial.config.seed);
    checks.push('管理画面の書き出し、復元の取消、ファイルから復元');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }

  const fixtures = [
    ['空の保存', {}],
    ['予備のみ', { backup: { world: primary } }],
    ['破損保存', { primary: '{broken', backup: '{broken-backup' }],
    ['未来版保存', { primary: { world: { ...primary, simulationVersion: primary.simulationVersion + 1 } } }],
  ];
  for (const [name, values] of fixtures) {
    const { context: fixtureContext, page: fixturePage, errors: fixtureErrors } =
      await openContext(browser, origin);
    try {
      await openStoragePage(fixturePage, origin);
      await fixturePage.evaluate(async values => {
        const { openGardenDatabase, transact } = await import('/src/persistence/database.js');
        const db = await openGardenDatabase();
        await transact(db, ['worlds'], 'readwrite', store => {
          for (const [key, value] of Object.entries(values)) store.put(value, key);
        });
        db.close();
      }, values);
      const response = await fixturePage.goto(`${origin}/reset/`, { waitUntil: 'load' });
      assert.equal(response.status(), 200, '/reset/を直接開ける');
      await confirmReset(fixturePage);
      await readyForSetup(fixturePage);
      assert.equal(fixturePage.url(), `${origin}/`);
      await assertEmptySaves(fixturePage);
      assert.deepEqual(fixtureErrors, []);
      checks.push(`${name}を/reset/からリセット`);
    } finally { await fixtureContext.close(); }
  }
  return { checks };
}

/** 権限/削除失敗時に成功へ進まず、旧世界の復元・新規保存を起こさない。 */
export async function resetFailureCase(browser, origin) {
  const checks = [];
  for (const mode of ['primary', 'backup', 'photos']) {
    const { context, page, errors } = await openContext(browser, origin);
    try {
      await seedGarden(page, origin, createWorld({ seed: '削除失敗の庭' }));
      const primary = await readGarden(page);
      await context.addInitScript(failure => {
        const remove = IDBObjectStore.prototype.delete;
        const clear = IDBObjectStore.prototype.clear;
        IDBObjectStore.prototype.delete = function (key) {
          if (key === failure) throw new DOMException('denied', 'SecurityError');
          return remove.call(this, key);
        };
        IDBObjectStore.prototype.clear = function () {
          if (this.name === failure) throw new DOMException('denied', 'SecurityError');
          return clear.call(this);
        };
      }, mode);
      await page.goto(origin + '/reset', { waitUntil: 'load' });
      await confirmReset(page);
      await waitUntil(async () => (await page.locator('#manage-error').textContent()).includes('リセットできませんでした'),
        'リセット失敗の通知がありません。');
      assert.equal(page.url(), origin + '/reset', '失敗時はリセット完了として遷移しない');
      assert.equal(await page.locator('#start-button').isDisabled(), true);
      assert.equal(await page.locator('#manage-panel').isVisible(), true);
      assert.equal(await page.locator('#observation-panel').isVisible(), false);
      await page.evaluate(() => {
        document.getElementById('setup-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        window.dispatchEvent(new Event('pagehide'));
      });
      assert.equal(page.url(), origin + '/reset');
      assert.equal(await page.locator('#start-button').isDisabled(), true);
      assert.equal(await page.evaluate(() => document.body.classList.contains('observing')), false);
      assert.deepEqual(await readGarden(page), primary, '削除失敗時も主保存を保持する');
      assert.deepEqual(errors, []);
      checks.push(mode + 'の削除拒否');
    } finally { await context.close(); }
  }
  return { checks };
}
