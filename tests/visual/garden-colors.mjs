import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { flowerHue, petalColor } from '../../src/core/color.js';
import { savedWorld } from './saved-garden.mjs';

export async function gardenColorsCase(isolatedPage, screenshot, width) {
  const compact = width < 384;
  const world = createWorld();
  // 同じ色を持つ別の株、基本の6色以外の株、画面下端で字幕が重なる本人を用意。
  const blooms = world.flowers.filter(f => f.phase === 'bloom');
  blooms[0].heritage.color = '#ff879f';
  blooms[1].heritage.color = blooms[2].heritage.color;
  blooms[1].heritage.branchSpread = .1;
  blooms[2].heritage.branchSpread = .9;
  const palette = [...blooms].sort((a, b) => flowerHue(petalColor(a)) - flowerHue(petalColor(b)) || a.id - b.id);
  Object.assign(world.character, { x: 0, y: world.height - 1 });
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const canvas = page.locator('#garden');
    const close = await canvas.boundingBox();
    await press('#watch');
    const view = await canvas.boundingBox();
    const layout = gardenSceneLayout(world, { compact });
    const scale = view.width / layout.pixelWidth;
    assert.equal(scale, Math.ceil(Math.max(width / layout.pixelWidth, 800 / layout.pixelHeight)));
    assert(view.width < close.width);
    const caption = await page.locator('#observation-panel').boundingBox();
    assert(caption.y + caption.height <= view.y + scale * layout.characterBounds.top, '地図下端の主役を隠さない');
    await screenshot(page, 'watch-edge-' + width);
    await page.keyboard.press('h');
    assert(await page.locator('#observation-panel').isHidden());
    assert.deepEqual(await canvas.boundingBox(), view);
    await page.keyboard.press('Escape');
    assert.deepEqual(await canvas.boundingBox(), close);
    await press('#overview');
    await press('[data-layer="flowers"]');
    const slider = page.locator('#flower-palette input');
    const panel = page.locator('#flower-map');
    const track = await slider.boundingBox();
    assert(track.width > 0 && track.x >= 0 && track.x + track.width <= width);
    const samplesById = new Map();
    for (const [index, plant] of palette.entries()) {
      const x = track.x + (index + 0.5) * track.width / palette.length;
      const y = track.y + track.height / 2;
      if (compact) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      assert.equal(await panel.getAttribute('data-flower'), String(plant.id));
      const sample = page.locator('#flower-visit canvas');
      assert.equal(await sample.getAttribute('data-color'), petalColor(plant));
      if (plant === blooms[1]) assert.match(await panel.textContent(), /四弁/);
      if (plant === blooms[2]) assert.match(await panel.textContent(), /星形/);
      samplesById.set(plant.id, await sample.evaluate(icon => icon.toDataURL()));
    }
    assert.notEqual(samplesById.get(blooms[1].id), samplesById.get(blooms[2].id), '同色の株でも花の形を描き直す');
    await slider.press('Home');
    assert.equal(await panel.getAttribute('data-flower'), String(palette[0].id));
    await slider.press('ArrowRight');
    assert.equal(await panel.getAttribute('data-flower'), String(palette[1].id));
    await screenshot(page, 'palette-' + width);
    const message = page.locator('#message');
    await message.evaluate(el => { el.hidden = false; el.textContent = '庭を保存しました'; });
    const notice = await message.boundingBox();
    assert(notice.y + notice.height <= (await panel.boundingBox()).y, '通知が花の地図の操作欄を隠さない');
    await message.evaluate(el => { el.hidden = true; el.textContent = ''; });
    await press('#overview');
    await press('#seed-box');
    const samples = page.locator('summary .flower-sample');
    assert.equal(await samples.count(), world.progress.seeds.length);
    assert(await samples.first().evaluate(icon => icon.parentElement.offsetHeight < icon.offsetHeight * 2));
    await screenshot(page, 'seed-colors-' + width);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(await savedWorld(page, { away: true }), world);
    return { width, scale, close: close.width / layout.pixelWidth, colors: palette.map(petalColor) };
  } finally { await context.close(); }
}
