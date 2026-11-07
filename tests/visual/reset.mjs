import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { waitUntil } from '../support/wait-until.js';

const OTHER_KEY = 'reset-check.unrelated';
const OTHER_VALUE = 'この保存は残す';

function savedWorld(seed = 'リセット前の庭') {
  const world = createWorld({ seed });
  stepWorld(world, 120);
  return JSON.stringify(world);
}

async function openContext(browser, origin, values = {}) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries({
      [OTHER_KEY]: OTHER_VALUE, ...values,
    }).map(([name, value]) => ({ name, value })) }] },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, errors };
}

async function readyForSetup(page) {
  await waitUntil(() => page.evaluate(() => {
    const button = document.getElementById('start-button');
    return Boolean(button && !button.disabled);
  }),
    'リセット後の初期設定を開始できません。', 15000);
  assert.equal(await page.locator('#setup-panel').isVisible(), true);
  assert.equal(await page.locator('#observation-panel').isVisible(), false);
  assert.equal(await page.evaluate(() => document.body.classList.contains('observing')), false);
}

async function assertEmptySaves(page) {
  const values = await page.evaluate(([primary, backup, other]) => ({
    primary: localStorage.getItem(primary), backup: localStorage.getItem(backup),
    other: localStorage.getItem(other),
  }), [SAVE_KEY, BACKUP_KEY, OTHER_KEY]);
  assert.deepEqual(values, { primary: null, backup: null, other: OTHER_VALUE },
    '主保存・予備だけを消し、無関係な保存を保持する');
}

/** 実ナビゲーションと、BFcache復帰イベントの制御確認は分けて記録する。 */
export async function resetNavigationCase(browser, origin, output) {
  const primary = savedWorld(), backup = savedWorld('リセット前の予備');
  const { context, page, errors } = await openContext(browser, origin, {
    [SAVE_KEY]: primary, [BACKUP_KEY]: backup,
  });
  const checks = [];
  try {
    await page.goto(`${origin}/?before-reset`, { waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')),
      '既存の庭を再開できません。');
    const response = await page.goto(`${origin}/reset?from=address-bar#reset`, { waitUntil: 'load' });
    assert.equal(response.status(), 200, '/resetを直接開ける');
    await readyForSetup(page);
    assert.equal(page.url(), `${origin}/`, 'リセット完了時にquery/hashも含めて通常URLへ戻す');
    await assertEmptySaves(page);
    assert.equal(await page.locator('#seed').inputValue(), 'こもれび');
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
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).config.seed, SAVE_KEY),
      'リセット後の新しい庭');
    await page.reload({ waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')),
      'リセット後の新世界を再開できません。');
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).config.seed, SAVE_KEY),
      'リセット後の新しい庭');
    checks.push('新規開始した庭を保存・再開');

    // 実BFcacheの採用有無に依存せず、保持された旧mainが復活する分岐を直接確認する。
    const reloadedAfterRestore = page.waitForNavigation({ waitUntil: 'load' });
    const afterRestore = await page.evaluate(([primaryKey, backupKey]) => {
      localStorage.removeItem(primaryKey);
      localStorage.removeItem(backupKey);
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      window.dispatchEvent(new Event('pagehide'));
      return { primary: localStorage.getItem(primaryKey), backup: localStorage.getItem(backupKey) };
    }, [SAVE_KEY, BACKUP_KEY]);
    assert.deepEqual(afterRestore, { primary: null, backup: null },
      'BFcache復帰時の再読込が旧世界を終了時保存しない');
    await reloadedAfterRestore;
    await readyForSetup(page);
    await assertEmptySaves(page);
    checks.push('制御したpageshow.persistedから再読込し旧世界を再保存しない');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }

  const future = JSON.parse(primary); future.simulationVersion += 1;
  const fixtures = [
    ['空の保存', {}],
    ['予備のみ', { [BACKUP_KEY]: backup }],
    ['破損保存', { [SAVE_KEY]: '{broken', [BACKUP_KEY]: '{broken-backup' }],
    ['未来版保存', { [SAVE_KEY]: JSON.stringify(future), [BACKUP_KEY]: backup }],
  ];
  for (const [name, values] of fixtures) {
    const { context: fixtureContext, page: fixturePage, errors: fixtureErrors } =
      await openContext(browser, origin, values);
    try {
      const response = await fixturePage.goto(`${origin}/reset/`, { waitUntil: 'load' });
      assert.equal(response.status(), 200, '/reset/を直接開ける');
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
  const primary = savedWorld(), backup = savedWorld('削除失敗の予備'), checks = [];
  for (const mode of ['storage', SAVE_KEY, BACKUP_KEY]) {
    const { context, page, errors } = await openContext(browser, origin, {
      [SAVE_KEY]: primary, [BACKUP_KEY]: backup,
    });
    try {
      await context.addInitScript(({ failure, primaryKey, backupKey }) => {
        const storage = window.localStorage;
        window.__resetStorageForTest = storage;
        if (failure === 'storage') {
          Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
        } else {
          const remove = Storage.prototype.removeItem;
          Storage.prototype.removeItem = function (key) {
            if (key === failure) throw new DOMException('denied', 'SecurityError');
            return remove.call(this, key);
          };
        }
        window.__resetKeysForTest = [primaryKey, backupKey];
      }, { failure: mode, primaryKey: SAVE_KEY, backupKey: BACKUP_KEY });
      await page.goto(`${origin}/reset`, { waitUntil: 'load' });
      await waitUntil(async () => (await page.locator('#notice').textContent()).includes('リセットできませんでした'),
        'リセット失敗の通知がありません。');
      // 通知は素材awaitより前。描画・イベント登録まで終わってから開始停止を調べる。
      await waitUntil(() => page.evaluate(() => Boolean(document.getElementById('garden')?.style.width)),
        'リセット失敗後の初期画面を描画できません。', 15000);
      assert.equal(page.url(), `${origin}/reset`, '失敗時はリセット完了として遷移しない');
      assert.equal(await page.locator('#start-button').isDisabled(), true);
      assert.equal(await page.locator('#setup-panel').isVisible(), true);
      assert.equal(await page.locator('#observation-panel').isVisible(), false);
      await page.locator('#seed').press('Enter');
      await page.evaluate(() => {
        document.getElementById('setup-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        window.dispatchEvent(new Event('pagehide'));
      });
      assert.equal(page.url(), `${origin}/reset`);
      assert.equal(await page.locator('#start-button').isDisabled(), true);
      const remaining = await page.evaluate(otherKey => ({
        primary: window.__resetStorageForTest.getItem(window.__resetKeysForTest[0]),
        backup: window.__resetStorageForTest.getItem(window.__resetKeysForTest[1]),
        other: window.__resetStorageForTest.getItem(otherKey),
        observing: document.body.classList.contains('observing'),
      }), OTHER_KEY);
      assert.equal(remaining.observing, false, '復元も新規開始もしない');
      assert.equal(remaining.primary, primary, '失敗時に新しい世界で主保存を上書きしない');
      if (mode !== SAVE_KEY) assert.equal(remaining.backup, backup);
      assert.equal(remaining.other, OTHER_VALUE);
      assert.deepEqual(errors, []);
      checks.push(mode === 'storage' ? '保存領域の取得拒否' : `${mode}の削除拒否`);
    } finally { await context.close(); }
  }
  return { checks };
}
