import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { savedWorld, seedGarden } from './saved-garden.mjs';
import { waitUntil } from '../support/wait-until.js';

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
    world.progress.tutorial = 'done';
    tileAt(world, 14, 14).visits = 5;
    tileAt(world, 17, 14).visits = 6;
    tileAt(world, 16, 15).puddle = 0.85;
    tileAt(world, 12, 16).twigs = 0.5;
    tileAt(world, 15, 17).twigs = 0.5;
    await seedGarden(page, origin, world);
    await page.goto(origin);
    await page.clock.runFor(64);
    assert.deepEqual(await savedWorld(page), world);
    const press = locator => compact ? locator.tap() : locator.click();
    const layout = gardenSceneLayout(world, { compact });
    const place = async (name, x, y) => {
      await press(page.locator('#care'));
      await press(page.getByRole('button', { name }));
      const box = await page.locator('#garden').boundingBox();
      const px = box.x + (layout.offsetX + (x + 0.5) * layout.tile) * box.width / layout.pixelWidth;
      const py = box.y + (layout.offsetY + (y + 0.5) * layout.tile) * box.height / layout.pixelHeight;
      assert(px > 0 && px < width && py > 0 && py < 800, '設置先が画面内にある');
      if (compact) await page.touchscreen.tap(px, py);
      else await page.mouse.click(px, py);
      const preview = await page.locator('#sheet-content').textContent();
      assert.match(preview, name);
      assert.match(preview, x === 16 ? /光 3/ : /小枝.*の葉を一束/);
      await press(page.locator('#confirm-action'));
    };
    await press(page.locator('#pause'));
    await place(/飛び石を置く/, 16, 15);
    await place(/風車を作る/, 12, 16);
    await place(/葉のモビールを作る/, 15, 17);
    await waitUntil(async () => (await savedWorld(page)).progress.queue.length === 3, '3件の予約が保存されません。');
    const queued = await savedWorld(page);
    assert.equal(queued.rngState, world.rngState);
    await press(page.locator('#pause'));
    await page.clock.runFor(400);
    assert.match(await page.locator('#current-action').textContent(), /飾り|モビール/);
    await press(page.locator('#follow'));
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
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await savedWorld(page, { away: true });
    assert.equal(saved.characters[0].social.task?.kind, 'stroll');
    assert.equal(tileAt(saved, 16, 15).stone, true);
    assert.deepEqual(saved.ornaments.map(item => item.kind), ['pinwheel', 'mobile']);
    stepWorld(queued, 300 - queued.tick);
    assert.equal(queued.bird?.phase, 'perch');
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
    }, { world: queued, compact });
    assert.deepEqual(result, { visible: true, same: true, intact: true });
    stepWorld(queued, saved.tick - queued.tick);
    assert.deepEqual(saved, queued);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await context.close();
  }
}
