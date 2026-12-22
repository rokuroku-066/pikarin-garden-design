import assert from 'node:assert/strict';
import { TICK_MS } from '../../src/core/config.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { saveOnLeave } from './saved-garden.mjs';
import { journeyBloomTick } from './seed-journey.mjs';

export async function flowerRelativesCase(isolatedPage) {
  // 形質のない株と、それを親に持つ株を用意した表示用試料。
  const world = createWorld();
  const [parent, child] = world.flowers.filter(f => f.phase === 'bloom');
  delete parent.heritage;
  // 幅1280pxでは操作欄を持ち上げないと選択枠が隠れるよう、右下に置く。
  parent.x = world.width - 8;
  parent.y = world.height - 2;
  child.parents = [parent.id];
  const { page, context } = await isolatedPage({ width: 667, height: 375 }, { world });
  try {
    const panel = page.locator('#flower-map');
    await page.locator('#overview').click();
    await page.locator('[data-layer="flowers"]').click();
    await page.clock.runFor(32);
    assert.equal(await panel.getAttribute('data-flower'), String(parent.id));
    assert.doesNotMatch(await panel.textContent(), /世代|undefined/);
    const rect = await page.locator('#garden').boundingBox();
    const nav = await panel.boundingBox();
    assert(rect.height > 150 && rect.y + rect.height < nav.y, '横向きで地図が小さくなりすぎず、操作欄に隠れない');
    await page.locator('#flower-child').click();
    assert.equal(await panel.getAttribute('data-flower'), String(child.id));
    await page.locator('#flower-parent').click();
    assert.equal(await panel.getAttribute('data-flower'), String(parent.id));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.locator('#flower-visit').click();
    const sheet = await page.locator('#sheet-content').textContent();
    assert(sheet.includes('小花　開花　株 ' + parent.id));
    assert.doesNotMatch(sheet, /undefined/);
    // 倍率の切り替えとウィンドウのリサイズは別。読み込み時のタイル幅を使う。
    const layout = gardenSceneLayout(world);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.clock.runFor(64);
      const garden = await page.locator('#garden').boundingBox();
      const top = garden.y + (layout.offsetY + parent.y * layout.tile - 1) * garden.height / layout.pixelHeight;
      for (const selector of ['#observation-panel', '#tools']) {
        const box = await page.locator(selector).boundingBox();
        if (width === 1280) assert(box, selector + 'が表示される');
        if (box) assert(box.y + box.height <= top, width + 'pxで' + selector + 'の下端 ' + (box.y + box.height)
          + ' が選択枠の上端 ' + top + ' にかからない');
      }
    }
    return { parent: parent.id, child: child.id, height: rect.height };
  } finally { await context.close(); }
}

export async function flowerMapCase(isolatedPage, screenshot, width) {
  // 1号の毛にくっついた種。開花すると地図での並びが変わる。
  const world = stepWorld(createWorld({ terrain: 'grove' }), journeyBloomTick - 1);
  const flower = world.flowers.find(f => f.journey?.actorId === 1);
  assert.equal(flower.phase, 'bud');
  const compact = width < 384;
  const layout = gardenSceneLayout(world, { compact });
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const panel = page.locator('#flower-map');
    const icon = panel.locator('#flower-visit canvas');
    const selected = () => panel.getAttribute('data-flower');
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const overlay = () => page.locator('#garden-overlay').evaluate(canvas => canvas.toDataURL());
    const tapTile = async point => {
      const rect = await page.locator('#garden').boundingBox();
      const x = rect.x + (layout.offsetX + (point.x + 0.5) * layout.tile) * rect.width / layout.pixelWidth;
      const y = rect.y + (layout.offsetY + (point.y + 0.5) * layout.tile) * rect.height / layout.pixelHeight;
      if (compact) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };

    await press('#overview');
    const scenery = await overlay();
    const layer = '[data-layer="flowers"]';
    await press(layer);
    assert(await panel.isVisible());
    const first = await selected();
    assert(world.flowers.some(f => f.phase === 'bloom' && String(f.id) === first));
    const firstMarks = await overlay();
    await press('#flower-next');
    assert.notEqual(await selected(), first);
    assert(await overlay() !== firstMarks, '株を送ると地図の選択枠が移る');
    await press('#flower-prev');
    assert.equal(await selected(), first);
    await press('#flower-prev');
    const last = world.flowers.findLast(f => f.journey);
    assert.equal(await selected(), String(last.id), '最初の株から戻ると最後の株を選べる');
    await press('[data-layer=""]');
    assert(await panel.isHidden());
    assert(await overlay() === scenery, '風景に戻すと印が消える');

    await press(layer);
    assert.equal(await selected(), first, '地図を開き直すと選択が戻る');
    await tapTile(flower);
    assert.equal(await selected(), String(flower.id), '開花前も運ばれた株は選べる');
    assert(await icon.isHidden());
    await page.clock.runFor(TICK_MS);
    stepWorld(world);
    assert.equal(flower.phase, 'bloom');
    assert.equal(await selected(), String(flower.id), '開花後も同じ株を選び続ける');
    assert(await icon.isVisible());
    assert.equal(await icon.getAttribute('data-color'), flower.heritage.color);
    assert.match(await panel.textContent(), /1号/);
    assert(await page.locator('#seed-bloom').isHidden(), '全景での開花は操作を遮らない');
    const empty = { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) };
    assert(!world.flowers.some(f => f.x === empty.x && f.y === empty.y && (f.journey || f.phase === 'bloom')));
    await tapTile(empty);
    assert.equal(await selected(), String(flower.id));
    const marked = await overlay();
    assert(marked !== scenery);
    await page.keyboard.press('h');
    assert(await panel.isHidden());
    assert(await overlay() === scenery, 'UIを隠す間は花の印も隠す');
    await page.keyboard.press('h');
    assert.equal(await page.locator(layer).getAttribute('aria-pressed'), 'true');
    assert.equal(await selected(), String(flower.id));
    assert(await overlay() === marked, '選択と印を戻す');
    for (const selector of ['#map-layers', '#flower-key', '#flower-map']) {
      assert(await page.locator(selector).evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.left >= 0 && box.right <= innerWidth && box.top >= 0
          && box.bottom <= innerHeight && el.scrollWidth <= el.clientWidth;
      }), selector + ' が画面に収まる');
    }
    await screenshot(page, 'flower-map-' + width);
    await press('#flower-visit');
    assert(await panel.isHidden());
    const content = page.locator('#sheet-content');
    assert((await content.textContent()).includes('株 ' + flower.id));
    await press('#sheet-content button:text-is("1号の家系図")');
    assert.equal(await content.locator('.seed-journey').getAttribute('data-flower'), String(flower.id));
    const saved = await saveOnLeave(page);
    assert(JSON.stringify(saved) === JSON.stringify(world), '地図を開かずに進めた庭と保存・乱数が一致');
    return { tick: saved.tick, flowerId: flower.id, actorId: flower.journey.actorId };
  } finally { await context.close(); }
}
