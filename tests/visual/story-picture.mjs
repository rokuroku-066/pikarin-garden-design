import assert from 'node:assert/strict';
import { finishBuilding } from '../support/building.js';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld } from './saved-garden.mjs';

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
          return [...document.querySelectorAll('.garden-caption, #controls > *, #observation-panel, #ambience-controls')].every(el => {
            const r = el.getBoundingClientRect();
            return !r.width || b.right <= r.left || b.left >= r.right || b.top >= r.bottom || b.bottom <= r.top;
          });
        }));
      };
      if (kind === 'completion') {
        await check();
        await screenshot(page, 'building-follow-' + width);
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
