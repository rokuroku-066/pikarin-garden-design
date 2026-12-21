import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { savedWorld, saveOnLeave, seedGarden } from './saved-garden.mjs';

export async function gardenWalksCase(browser, origin, output, width) {
  const compact = width < 384;
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: compact });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const epoch = Date.UTC(2026, 10, 1, 6);
    await page.clock.install({ time: new Date(epoch) });
    await page.clock.pauseAt(new Date(epoch + 1000));
    const world = createWorld();
    world.tick = 199;
    world.character.lastBuildTick = world.tick;
    world.character.lastNestWorkTick = world.tick;
    tileAt(world, 14, 14).visits = 5;
    tileAt(world, 17, 14).visits = 6;
    tileAt(world, 16, 15).puddle = 0.85;
    await seedGarden(page, origin, world);
    await page.goto(origin);
    await page.clock.runFor(64);
    assert.deepEqual(await savedWorld(page), world);
    await page.clock.runFor(400);
    for (let i = 0; i < 4; i++) await page.clock.fastForward(1000);
    await page.screenshot({ path: resolve(output, 'garden-walks-' + width + '.png') });
    for (let i = 0; i < 21; i++) await page.clock.fastForward(1000);
    await page.screenshot({ path: resolve(output, 'bird-' + width + '.png') });
    // 小鳥のあとに採集や枝を外すしぐさが入る。散歩を始めた時点の字幕と保存を照合する。
    const stroll = /お散歩|巡って|回り道/;
    let caption = '';
    for (let i = 0; i < 100 && !stroll.test(caption); i++) {
      await page.clock.fastForward(2000);
      caption = await page.locator('#current-action').textContent();
    }
    assert.match(caption, stroll);
    const saved = await saveOnLeave(page);
    assert.equal(saved.characters[0].social.task?.kind, 'stroll');
    stepWorld(world, 300 - world.tick);
    assert.equal(world.bird?.phase, 'perch');
    const result = await page.evaluate(async ({ world, compact }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const before = JSON.stringify(world);
      const frame = world => {
        renderer.render(world, 1000);
        return canvas.toDataURL();
      };
      const first = frame(world);
      const visible = first !== frame({ ...world, bird: null });
      return { visible, same: first === frame(world), intact: before === JSON.stringify(world) };
    }, { world, compact });
    assert.deepEqual(result, { visible: true, same: true, intact: true });
    stepWorld(world, saved.tick - world.tick);
    assert.deepEqual(saved, world);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await context.close();
  }
}
