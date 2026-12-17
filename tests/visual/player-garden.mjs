import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { waitUntil } from '../support/wait-until.js';
import { savedWorld, seedGarden } from './saved-garden.mjs';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

// 画面で種まきから初花まで進め、停止・視点・思い出帳を触ってから実保存の中身と照合する。
export async function playerGardenCase(browser, origin, output) {
  const context = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  try {
    const errors = [];
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    const epoch = Date.UTC(2026, 10, 1, 6);
    await page.clock.install({ time: new Date(epoch) });
    await page.clock.pauseAt(new Date(epoch + 1000));
    await page.goto(origin);
    const tap = selector => page.locator(selector).tap();
    await tap('#start-button');
    await page.clock.runFor(48);
    const initial = await savedWorld(page);
    assert.equal(initial.progress.seeds.length, 3);
    await tap('#pause');
    const time = await page.locator('#world-time').textContent();
    await tap('#guide');
    assert.match(await page.locator('#confirm-action').textContent(), /予約.*種 1粒/);
    await tap('#confirm-action');
    await page.clock.fastForward(1000);
    await waitUntil(async () => (await savedWorld(page)).progress.queue.length === 1, '停止中の操作が保存されません。');
    const paused = await savedWorld(page);
    assert.equal(await page.locator('#world-time').textContent(), time);
    assert.equal(paused.progress.seeds.length, 3);
    assert.equal(paused.rngState, initial.rngState);
    await tap('#pause');
    await page.clock.runFor(400);
    assert.match(await page.locator('#guide').textContent(), /光/);
    await tap('#guide');
    assert.match(await page.locator('#confirm-action').textContent(), /光 2/);
    await tap('#confirm-action');
    await page.clock.runFor(320);
    assert.match(await page.locator('#guide').textContent(), /芽/);
    assert.match(await page.locator('#light-count').textContent(), /^18/);
    for (let i = 0; i < 62; i++) await page.clock.fastForward(1000);
    await page.clock.runFor(64);
    assert.equal(await page.locator('#lesson').isVisible(), false);
    await tap('#memories');
    await page.getByRole('button', { name: '季節の一枚', exact: true }).tap();
    await waitUntil(() => page.evaluate(() => Boolean(document.querySelector('#sheet img')?.naturalWidth)),
      '初花の写真を表示できません。');
    await page.screenshot({ path: resolve(output, 'first-bloom.png') });
    await tap('#close-sheet');
    await tap('#overview');
    await tap('[data-layer="water"]');
    assert.equal(await page.locator('[data-layer="water"]').getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: resolve(output, 'map-water.png') });
    await tap('#overview');
    await tap('#watch');
    assert.equal(await page.locator('#tools').isVisible(), false);
    await page.touchscreen.tap(180, 320);
    assert.equal(await page.locator('#tools').isVisible(), true);
    await page.mouse.move(88, 244);
    await page.mouse.down();
    await page.mouse.move(165, 301, { steps: 3 });
    await page.mouse.up();
    await tap('#follow');
    assert.equal(await page.locator('#follow').isVisible(), false);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await savedWorld(page, { away: true });
    const bloom = saved.diary.find(entry => entry.type === 'first-garden-flower');
    assert(bloom && bloom.tick <= 244, '注光後の240刻み以内に開花する');
    assert.equal(saved.progress.seeds.filter(item => !item.representative).length, 2);
    assert(BigInt(saved.progress.today['初めての開花']) >= 3000000n);
    assert.deepEqual(errors, []);
    return { bloom: bloom.tick, balance: saved.progress.balance, photos: saved.records.photos.length };
  } finally { await context.close(); }
}

// 解放済みの庭を読み込み、実際の画面から能力購入・設定・株の保護を行う。
export async function gardenToolsCase(browser, origin, output) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const world = createWorld();
    Object.assign(world.progress, { balance: '100000000', tutorial: 'done', successes: { water: 3 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    const epoch = Date.UTC(2026, 10, 1, 6);
    await page.clock.install({ time: new Date(epoch) });
    await page.clock.pauseAt(new Date(epoch + 1000));
    await seedGarden(page, origin, world);
    await page.goto(origin);
    await page.clock.runFor(48);
    const click = selector => page.locator(selector).click();
    const button = name => page.getByRole('button', { name }).click();
    await click('#power');
    await button(/解放する.*光 40/);
    await click('#confirm-action');
    await page.clock.runFor(400);
    await click('#power');
    await button(/新しく設定/);
    await page.getByLabel('1日の予算').fill('8');
    await page.screenshot({ path: resolve(output, 'watch-settings.png') });
    await button('見守りを設定する');
    await page.clock.runFor(320);
    await click('#overview');
    const box = await page.locator('#garden').boundingBox();
    const layout = gardenSceneLayout(world);
    const bush = world.bushes[0];
    await page.mouse.click(box.x + (layout.offsetX + (bush.x + 0.5) * layout.tile) * box.width / layout.pixelWidth,
      box.y + (layout.offsetY + (bush.y + 0.5) * layout.tile) * box.height / layout.pixelHeight);
    const card = page.locator('article').filter({ hasText: '花の茂み' });
    await card.getByRole('button', { name: '保護する' }).click();
    await page.clock.runFor(320);
    await click('#care');
    await button('ぴかりんと遊ぶ');
    await button('光遊びに誘う');
    await page.clock.runFor(320);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await savedWorld(page, { away: true });
    assert.equal(saved.progress.powers.watch, 1);
    assert.equal(saved.progress.today['見守り'], '-40000000');
    assert.equal(saved.progress.rules[0].budget, 8);
    assert.equal(saved.progress.rules[0].type, 'water');
    assert.equal(saved.bushes.find(item => item.id === bush.id).protected, true);
    assert(saved.social.invitationUntil > saved.tick || saved.social.task?.kind === 'play');
    assert.deepEqual(errors, []);
    return { rule: saved.progress.rules[0], protected: bush.id };
  } finally { await context.close(); }
}
