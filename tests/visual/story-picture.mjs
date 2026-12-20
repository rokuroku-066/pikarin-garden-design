import assert from 'node:assert/strict';
import { finishBuilding } from '../support/building.js';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld } from './saved-garden.mjs';

// 自動観察で紹介していない建物にも、重なる木の画素だけに透過が効くか。
async function checkFoliage(page, world, compact) {
  const result = await page.evaluate(async ({ world, compact }) => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
    const { paintSettlement } = await import('/src/rendering/settlements.js');
    const canvas = document.createElement('canvas');
    const renderer = createRenderer(canvas, { compact });
    const site = world.settlements[0];
    Object.assign(site, { x: world.width - 8, y: world.height - 8 });
    const tree = { ...world.trees[0], x: site.x, y: site.y + 2, growth: 1 };
    const sample = document.createElement('canvas');
    paintSettlement(sample, world, site);
    const mask = sample.getContext('2d').getImageData(0, 0, 56, 52).data;
    const frame = (trees, settlements) => {
      const garden = { ...world, trees, bushes: [], flowers: [], settlements };
      const { offsetX, offsetY, tile } = gardenSceneLayout(garden, { compact });
      renderer.render(garden, 0);
      const x = offsetX + Math.round((site.x + .5) * tile) - 28;
      const y = offsetY + Math.round((site.y + .7) * tile) - 45;
      return canvas.getContext('2d').getImageData(x, y, 56, 52).data;
    };
    const open = frame([], [site]), actual = frame([tree], [site]);
    const bare = frame([], []), leaves = frame([tree], []);
    let overlap = 0, visible = 0;
    for (let i = 0; i < mask.length; i += 4) {
      const delta = (a, b) => Math.max(...[0, 1, 2].map(k => Math.abs(a[i + k] - b[i + k])));
      if (mask[i + 3] < 255 || delta(bare, leaves) < 45 || delta(open, leaves) < 45) continue;
      overlap++;
      if (delta(open, actual) < 24) visible++;
    }
    return { overlap, visible };
  }, { world, compact });
  assert.ok(result.overlap > 30, JSON.stringify(result));
  assert.ok(result.visible >= .9 * result.overlap, JSON.stringify(result));
}

export async function storyPictureCase(isolatedPage, screenshot, width) {
  const pictures = [];
  for (const [kind, world] of [['completion', finishBuilding()], ['inherit', storyGarden().world]]) {
    const { page, context } = await isolatedPage({ width, height: 800 }, { world });
    try {
      await page.locator('#pause').click();
      const card = page.locator('.story-picture');
      const check = async () => {
        assert.ok(await card.isVisible());
        assert.ok(await card.evaluate(node => {
          const b = node.getBoundingClientRect();
          if (b.top < 0 || b.left < 0 || b.bottom > innerHeight || b.right > innerWidth) return false;
          return [...document.querySelectorAll('.garden-caption, #controls > *, #observation-panel')].every(el => {
            const r = el.getBoundingClientRect();
            return !r.width || b.right <= r.left || b.left >= r.right || b.top >= r.bottom || b.bottom <= r.top;
          });
        }));
      };
      if (kind === 'completion') {
        await check();
        await screenshot(page, 'building-follow-' + width);
        await checkFoliage(page, world, width < 384);
      }
      await page.locator('#settings').click();
      assert.ok(await card.isHidden());
      await page.getByRole('button', { name: '自動観察', exact: true }).click();
      await page.clock.runFor(40);
      await check();
      const label = await card.textContent();
      assert.match(label, kind === 'completion' ? /完成/ : /親子の思い出.*1号 → 3号/);
      pictures.push(label);
      await screenshot(page, kind + '-' + width);
      await page.keyboard.press('h');
      assert.ok(await card.isHidden());
      await page.keyboard.press('h');
      await page.locator('#overview').click();
      assert.ok(await card.isHidden());
      assert.deepEqual(await savedWorld(page), world);
    } finally { await context.close(); }
  }
  return pictures;
}
