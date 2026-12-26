import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { vegetationMap } from '../../src/simulation/vegetation.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { saveOnLeave } from './saved-garden.mjs';

export async function vegetationMapCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const zones = vegetationMap(world).map(site => site.zone);
  const names = { water: '池', shore: '水辺', grove: '林', meadow: '花原', dry: '乾いた草地' };
  const { offsetX, offsetY, pixelWidth, pixelHeight, tile } = gardenSceneLayout(world);
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    const map = page.locator('#garden'), key = page.locator('#vegetation-key');
    const overlay = () => map.evaluate(canvas => canvas.toDataURL());
    const open = async () => {
      await page.locator('#overview').click();
      await page.locator('[data-layer="vegetation"]').click();
      await page.clock.runFor(32);
    };
    await open();
    assert.deepEqual(await key.locator('span').allTextContents(), Object.values(names));
    const box = await map.boundingBox(), legend = await key.boundingBox();
    assert.ok(legend.x + legend.width <= box.x || legend.y + legend.height <= box.y, '地図端に凡例を重ねない');
    const original = await overlay();
    await screenshot(page, 'vegetation-' + width);
    await page.keyboard.press('h');
    assert.ok(await key.isHidden());
    assert.notEqual(await overlay(), original);
    await page.keyboard.press('h');
    assert.equal(await overlay(), original);

    const index = plant => plant.y * world.width + plant.x;
    const tree = index(world.trees[0]), flower = index(world.flowers[0]);
    for (const i of [zones.length - 1, zones.indexOf('shore'), tree, flower, zones.indexOf('water')]) {
      const bounds = await map.boundingBox();
      const x = (offsetX + (i % world.width + .5) * tile) / pixelWidth;
      const y = (offsetY + (Math.floor(i / world.width) + .5) * tile) / pixelHeight;
      await page.mouse.click(bounds.x + x * bounds.width, bounds.y + y * bounds.height);
      const text = await page.locator('#sheet-content').textContent();
      assert.ok(await key.isHidden());
      if (zones[i] === 'water') {
        assert.match(text, /池の水面/);
        assert.doesNotMatch(text, /植生/);
      } else {
        assert.ok(text.includes('植生　' + names[zones[i]]));
        if (i === tree) assert.match(text, /の樹形/);
        if (i === flower) assert.match(text, /土を好みます/);
        await page.locator('#close-sheet').click();
        await open();
      }
    }
    assert.deepEqual(await saveOnLeave(page), world);
  } finally { await context.close(); }
}
