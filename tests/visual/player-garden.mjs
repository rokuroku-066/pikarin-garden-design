import assert from 'node:assert/strict';
import { waitUntil } from '../support/wait-until.js';
import { savedWorld, saveOnLeave } from './saved-garden.mjs';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { stepWorld } from '../../src/simulation/world.js';
import { enqueueOperation } from '../../src/progression/operations.js';

export async function playerGardenCase(isolatedPage, screenshot, width) {
  const compact = width < 384;
  const { context, page } = await isolatedPage({ width, height: 800 }, { hasTouch: compact });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const panel = page.locator('#sheet-content');
    await press('#start-button');
    await page.clock.runFor(48);
    const world = await savedWorld(page);
    const layout = gardenSceneLayout(world, { compact });
    const retired = '#care, #seed-box, #power, #balance, #lesson, #aim, [data-layer="light"]';
    assert.equal(await page.locator(retired).count(), 0);
    assert.deepEqual(await page.locator('#tools button').allTextContents(), ['寝床', '思い出', '観察', 'UIを隠す']);
    await press('#pause');
    const time = await page.locator('#world-time').textContent();
    assert.doesNotMatch(await page.locator('#message').textContent(), /手入れ|予約/);
    await press('#home');
    assert.equal(await page.locator('#sheet-title').textContent(), '寝床');
    assert.equal(await panel.locator('meter').count(), 2);
    assert.doesNotMatch(await panel.textContent(), /届ける|提案|贈る|休憩所/);
    await screenshot(page, 'home-' + width);
    await press('#close-sheet');

    const bloom = world.flowers.find(f => f.phase === 'bloom');
    const ground = { x: world.width - 2, y: world.height - 2 };
    for (const point of [ground, world.bushes[0], world.trees[0], bloom]) {
      await press('#overview');
      await press('[data-layer="visits"]');
      assert.equal(await page.locator('[data-layer="visits"]').getAttribute('aria-pressed'), 'true');
      const box = await page.locator('#garden').boundingBox();
      const x = box.x + (layout.offsetX + (point.x + 0.5) * layout.tile) * box.width / layout.pixelWidth;
      const y = box.y + (layout.offsetY + (point.y + 0.5) * layout.tile) * box.height / layout.pixelHeight;
      if (compact) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      assert.equal(await page.locator('#sheet-title').textContent(), `土地と植物（${point.x + 1}, ${point.y + 1}）`);
      assert.match(await panel.textContent(), /水分.*肥沃度.*日照.*通った回数/);
      assert.equal(await panel.locator('button:visible, input:visible, select:visible').count(), 0, '調査は閲覧のみ');
      if (point === bloom) {
        await press('#sheet-content summary');
        assert.match(await panel.textContent(), /花色/);
        await screenshot(page, 'inspect-flower-' + width);
      }
      await press('#close-sheet');
    }
    await press('#memories');
    await press('#sheet-content button:text-is("庭の系譜")');
    assert.ok(await panel.locator('details').count() > 0);
    assert.doesNotMatch(await panel.textContent(), /継承|種箱/);
    await press('#close-sheet');
    await press('#watch');
    assert(await page.locator('#tools').isHidden());
    if (compact) await page.touchscreen.tap(180, 320);
    else await page.mouse.click(180, 320);
    assert(await page.locator('#tools').isVisible());
    assert.equal(await page.locator('#world-time').textContent(), time);

    // 交流の予約だけが残り、ここまでの調査・表示では世界も乱数も変わらない。
    await press('#companions');
    await press('.companion');
    await press('#sheet-content summary:text-is("花を贈る")');
    await page.getByLabel('贈る花を選ぶ').selectOption(String(bloom.id));
    await screenshot(page, 'gift-' + width);
    await press('#sheet-content button:text-is("贈る")');
    const untouched = structuredClone(world);
    const gift = { type: 'gift', id: bloom.id, actorId: world.characters[0].id };
    assert.ok(enqueueOperation(world, gift).ok);
    await waitUntil(async () => (await savedWorld(page)).progress.queue.length === 1, '停止中の交流を保存');
    assert.deepEqual(await savedWorld(page), world);
    await press('#pause');
    await page.clock.runFor(400);
    await press('#memories');
    await press('#sheet-content button:text-is("季節の一枚")');
    await waitUntil(() => page.evaluate(() => Boolean(document.querySelector('#sheet img')?.naturalWidth)),
      '花を贈ったときの写真を表示できません。');
    await screenshot(page, 'gift-photo-' + width);
    await press('#close-sheet');
    await press('#companions');
    await press('.companion');
    await press('#sheet-content summary:text-is("花を贈る")');
    const decorated = page.getByLabel('贈る花を選ぶ').locator('option[value="' + bloom.id + '"]');
    assert(await decorated.isDisabled(), '寝床に飾った花は続けて選べない');
    const saved = await saveOnLeave(page);
    assert(saved.tick > world.tick);
    assert.deepEqual(saved, stepWorld(world, saved.tick - world.tick));
    stepWorld(untouched, saved.tick - untouched.tick);
    assert.equal(saved.characters[0].social.decoration.id, bloom.id);
    assert.deepEqual(saved.flowers, untouched.flowers, '贈り物で庭の花は変わらない');
    assert.deepEqual(saved.flowerSeeds, untouched.flowerSeeds);
    return { width, tick: saved.tick, photos: saved.records.photos.length };
  } finally { await context.close(); }
}
