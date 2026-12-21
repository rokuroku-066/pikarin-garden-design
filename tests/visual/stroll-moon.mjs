import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { enqueueOperation } from '../../src/progression/operations.js';
import { savedWorld } from './saved-garden.mjs';

export async function strollMoonCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  enqueueOperation(world, { type: 'skip' });
  while (world.tick < TICKS_PER_DAY && !(world.social.task?.kind === 'stroll'
    && world.social.task.index === 1 && world.character.action === 'social')) stepWorld(world);
  assert.ok(world.tick < TICKS_PER_DAY);
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    await page.locator('#pause').click();
    await page.locator('#settings').click();
    await page.getByRole('button', { name: '自動観察', exact: true }).click();
    await page.clock.runFor(48);
    const card = page.locator('.story-picture');
    assert.match(await card.textContent(), /お散歩.*2\/2/);
    assert.ok(await card.locator('canvas').evaluate(el => {
      const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 233 && data[i + 1] === 87 && data[i + 2] === 67) return true;
      }
      return false;
    }), '到着後も今の行き先の赤が顔の下に残る');
    const bounds = await card.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y > 0
      && bounds.y + bounds.height < (await page.locator('#observation-panel').boundingBox()).y);
    await screenshot(page, 'stroll-map-' + width);
    await page.keyboard.press('Escape');
    assert.ok(await card.isHidden());
    assert.deepEqual(await savedWorld(page), world);
    // 同じ池の同じ時刻で月だけを変える。樹冠の下で水面を見せる場合も二度描く。
    const result = await page.evaluate(async ({ world, day, compact }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { moonlight, paintMoon } = await import('/src/rendering/moonlight.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const canvas = document.createElement('canvas'), dial = document.createElement('canvas');
      dial.width = dial.height = 15;
      const renderer = createRenderer(canvas, { compact });
      const { offsetX, offsetY, tile } = gardenSceneLayout(world, { compact });
      world.weather = 'sunny';
      // 池の北岸の子も水面に映る。重なったマスでも月を消さない。
      Object.assign(world.character, { x: 24, previousX: 24, y: 4, previousY: 4, action: 'sleep' });
      const phases = new Set();
      const frame = () => {
        renderer.render(world, 1000, null, { highlight: { key: 'moon', point: {} } });
        return canvas.toDataURL();
      };
      for (let i = 0; i < 11; i++) {
        world.tick = i * day + 1800;
        const before = JSON.stringify(world);
        const moon = moonlight(world);
        paintMoon(dial, moon);
        phases.add(dial.toDataURL());
        if (frame() !== frame() || before !== JSON.stringify(world)) throw Error('月の再描画が不一致');
        if (moon.phase !== 5) continue;
        const cx = offsetX + Math.round((moon.x + .5) * tile);
        const cy = offsetY + Math.round((moon.y + .5) * tile);
        const pixels = canvas.getContext('2d').getImageData(cx - tile, cy - tile, 2 * tile, 2 * tile).data;
        let warm = 0;
        for (let j = 0; j < pixels.length; j += 4) if (pixels[j] > pixels[j + 2] + 8) warm++;
        if (warm < tile * tile) throw Error('満月が隠れている ' + warm);
      }
      return { phases: phases.size };
    }, { world, day: TICKS_PER_DAY, compact: width < 384 });
    assert.equal(result.phases, 11);
    return result;
  } finally { await context.close(); }
}
