import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { TICK_MS } from '../../src/core/config.js';

export async function greetingCase(isolatedPage, screenshot, width) {
  // 保存版52の親子が水辺で出会う場面。子は小石を持ち帰る途中。
  const world = createWorld();
  world.simulationVersion = 52;
  stepWorld(world, 13271);
  const compact = width < 384;
  const scene = gardenSceneLayout(world, { compact });
  const pair = scene.figures.filter(f => f.wave);
  assert.equal(pair.length, 2);
  assert.equal(world.characters.find(a => a.id === 4).treasures.carrying.kind, 'stone');
  const { page, context } = await isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  try {
    const caption = page.locator('#current-action');
    assert.match(await caption.textContent(), /1号.*子の4号と、手を振って/);
    const facts = await page.locator('#garden').evaluate((canvas, figures) => {
      const box = canvas.getBoundingClientRect();
      const scale = box.width / canvas.width;
      const caption = document.querySelector('#current-action').getBoundingClientRect();
      return figures.map(({ bounds, id }) => {
        const left = box.left + scale * bounds.left, right = left + scale * bounds.width;
        const top = box.top + scale * bounds.top, bottom = top + scale * bounds.height;
        return { id, left, right, top, bottom, visible: left >= 0 && right <= innerWidth
          && top >= 0 && bottom <= caption.top };
      });
    }, pair);
    assert.ok(facts.every(f => f.visible), JSON.stringify(facts));
    // 原稿の手の帯で、上げた側だけに差が出る。手を下ろした側と足は元のまま。
    const changed = await page.evaluate(async () => {
      const { drawPikarin } = await import('/src/rendering/pikarin.js');
      const ctx = document.createElement('canvas').getContext('2d');
      const pixels = wave => {
        ctx.clearRect(0, 0, 44, 44);
        drawPikarin(ctx, 22, 42, { wave });
        return new Uint32Array(ctx.getImageData(0, 26, 44, 18).data.buffer);
      };
      const original = pixels();
      return [false, true].map(right => {
        const raised = pixels({ right, lift: 1 });
        const changes = [0, 0, 0];
        for (let i = 0; i < original.length; i++) {
          if (raised[i] !== original[i]) changes[i >= 7 * 44 ? 2 : Number(i % 44 >= 22)]++;
        }
        return changes;
      });
    });
    assert.ok(changed[0][0] > 0 && changed[1][1] > 0);
    assert.deepEqual([changed[0][1], changed[1][0], changed[0][2], changed[1][2]], [0, 0, 0, 0]);
    await screenshot(page, 'greeting-' + width);
    await page.clock.runFor(6 * TICK_MS);
    assert.doesNotMatch(await caption.textContent(), /手を振って/);
    return { facts, changed };
  } finally { await context.close(); }
}
