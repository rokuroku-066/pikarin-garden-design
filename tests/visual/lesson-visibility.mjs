import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { savedWorld } from './saved-garden.mjs';

export async function lessonVisibilityCase(isolatedPage, screenshot, width) {
  const compact = width < 384;
  const results = [];
  for (const scene of ['dream', 'edge', 'bottom']) {
    const world = createWorld();
    if (scene === 'dream') {
      world.tick = 1600;
      Object.assign(world.character, {
        action: 'sleep', intent: 'sleep', actionTicks: 30, target: { x: world.nest.x, y: world.nest.y },
      });
      world.personality.dream = 'fruit';
    } else if (scene === 'bottom') {
      Object.assign(world.character, { x: Math.floor(world.width / 2), y: world.height - 1 });
    } else Object.assign(world.character, { x: 1, y: 0 });
    const { page, context } = await isolatedPage({ width, height: compact ? 600 : 800 }, { world, hasTouch: compact });
    try {
      const inspect = () => page.evaluate(bounds => {
        const canvas = document.getElementById('garden');
        const rect = canvas.getBoundingClientRect(), zoom = rect.width / canvas.width;
        const lesson = document.getElementById('lesson').getBoundingClientRect();
        const clock = document.querySelector('.garden-caption').getBoundingClientRect();
        const caption = document.getElementById('observation-panel').getBoundingClientRect();
        const tools = document.getElementById('tools').getBoundingClientRect();
        const hits = (x, y, w, h) => [lesson, clock, tools, caption].some(box =>
          rect.left + x * zoom < box.right && rect.left + (x + w) * zoom > box.left
          && rect.top + y * zoom < box.bottom && rect.top + (y + h) * zoom > box.top);
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let edge = 0, covered = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] !== 99 || pixels[i + 1] !== 87 || pixels[i + 2] !== 134) continue; // 雲の外枠
          edge++;
          if (hits(i / 4 % canvas.width, Math.floor(i / 4 / canvas.width), 1, 1)) covered++;
        }
        const actor = hits(bounds.left, bounds.top, bounds.width, bounds.height);
        const controls = document.querySelectorAll('.status-controls, .camera-controls, #lesson, #tools');
        const separate = [...controls].every(node => {
          const box = node.getBoundingClientRect();
          return clock.left >= box.right || clock.right <= box.left || clock.top >= box.bottom || clock.bottom <= box.top;
        });
        return { edge, covered, actor, top: lesson.top, clockTop: clock.top, clockLeft: clock.left, toolsTop: tools.top,
          clear: separate && clock.height > 0 && lesson.height > 0 && Math.max(clock.bottom, lesson.bottom) < caption.top };
      }, gardenSceneLayout(world, { compact }).characterBounds);
      const result = await inspect();
      results.push(result);
      if (scene === 'dream') assert(result.edge > 0);
      assert(result.clear && !result.covered && !result.actor, '案内、時刻、道具と字幕が主役や夢にかからない');
      await screenshot(page, 'lesson-' + scene + '-' + width);
      const press = id => compact ? page.locator(id).tap() : page.locator(id).click();
      if (scene === 'bottom') {
        await press('#overview');
        assert.equal(await page.locator('#tools').evaluate(node => node.style.translate), '');
        await press('#overview');
        await page.clock.runFor(32);
        assert.deepEqual(await inspect(), result);
      }
      await press('#guide');
      assert(await page.locator('#confirm-action').isVisible());
      await press('#close-sheet');
      await press('#follow');
      await page.clock.runFor(32);
      assert.deepEqual(await inspect(), result, '追従に戻ると案内が同じ位置に戻る');
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      assert(JSON.stringify(await savedWorld(page, { away: true })) === JSON.stringify(world), '世界・乱数不変');
    } finally { await context.close(); }
  }
  return results;
}
