import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { SAVE_KEY } from '../../src/persistence/storage.js';
import { waitUntil } from '../support/wait-until.js';

/** 隔離した実mainの開始・自動保存・再読込。利用者の保存には触れない。 */
export async function gardenClearingsUiCase(browser, origin, output) {
  const checks = [], errors = [];
  for (const viewport of [{ width: 1200, height: 800 }, { width: 360, height: 640 }]) {
    const size = viewport.width < 384 ? 'compact' : 'normal';
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin, { waitUntil: 'load' });
      await waitUntil(() => page.locator('#start-button').isEnabled(), `${size}: 初期設定準備`, 20000);
      await page.locator('#seed').fill(`新しい木立UI-${size}`);
      await page.locator('#start-button').click();
      await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), `${size}: 開始`);
      await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
      await waitUntil(() => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.tick > 0, SAVE_KEY), `${size}: 実自動保存`, 20000);
      const saved = await page.evaluate(key => {
        // 実際に進行/自動保存した後、保存再開の全状態比較のため非表示分岐で停止する。
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        return JSON.parse(localStorage.getItem(key));
      }, SAVE_KEY);
      assert(saved.tick > 0 && saved.simulationVersion === SIMULATION_VERSION && saved.tiles.every(tile => tile.litter === 0));
      assert.equal(await page.locator('#setup-panel').isVisible(), false);
      assert.equal(await page.locator('#observation-panel').isVisible(), true);
      await page.screenshot({ path: resolve(output, `garden-clearings-ui-${size}-started.png`) });
      await page.reload({ waitUntil: 'load' });
      await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), `${size}: 再開`);
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY), saved);
      await page.screenshot({ path: resolve(output, `garden-clearings-ui-${size}-resumed.png`) });
      checks.push({ size, newGame: true, automaticSaveTick: saved.tick, fullStateResume: true });
    } finally { await context.close(); }
  }
  await writeFile(resolve(output, 'garden-clearings-ui.json'), JSON.stringify({ checks, errors }, null, 2));
  assert.deepEqual(errors, []);
  return checks;
}
