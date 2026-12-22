import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createWorld } from '../../src/simulation/world.js';
import { readGarden, seedGarden } from './saved-garden.mjs';
import { waitUntil } from '../support/wait-until.js';

export async function livingGardenCase(browser, origin, output) {
  const errors = [], checks = [];
  for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 690 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      const world = createWorld();
      world.simulationVersion = 63;
      for (const key of ['invention', 'landscape', 'squares', 'coevolution']) delete world[key];
      await seedGarden(page, origin, world);
      await page.goto(origin);
      await page.locator('#settings').click({ timeout: 15000 });
      await page.getByText('今の庭に新しい暮らしを取り入れる').click();
      assert.equal((await readGarden(page)).world.simulationVersion, 63);
      await page.getByText('計算版64に更新する').click();
      await waitUntil(async () => (await readGarden(page)).world.simulationVersion === 64, '計算版の切り替え');
      await page.keyboard.press('Escape');
      const result = await page.evaluate(async compact => {
        const { createWorld, stepWorld } = await import('/src/simulation/world.js');
        const { createRenderer } = await import('/src/rendering/renderer.js');
        const { inspect } = await import('/src/ui/inspection.js');
        const { describeAction } = await import('/src/ui/narrative.js');
        const w = createWorld();
        stepWorld(w, 80);
        w.tick = 1720;
        const c = w.character;
        const x = w.width - 1, y = w.height - 1;
        Object.assign(c, { x, y, previousX: x, previousY: y, intent: 'explore', action: 'explore',
          target: { x, y }, path: [], actionTicks: 1 });
        w.squares.push({ x, y, open: true, founders: [1, 2] });
        for (let i = 1; i <= 5; i++) w.tiles[w.tiles.length - 1 - i].lightGrass = { color: '#9ddfff', strength: 1 };
        w.tiles.at(-3).legacyGlow = { id: 2, color: '#ff9588', strength: 0.9 };
        w.invention.marks.push({ x: x - 5, y: y - 2, id: 1, tick: w.tick, shape: 'cross' });
        w.invention.calls.push({ x, y, id: 1, tick: w.tick });
        const site = { groupId: 1, home: w.nest, kind: 'arch', x: x - 8, y: y - 4,
          parts: [0, 100, 200, 300].map(tick => ({ tick })), renovations: [],
          materialTraits: { branchSpread: .5, leafWidth: .5 },
          usage: { kind: 'store', recent: [], history: [{ kind: 'shelter', tick: 740 }, { kind: 'store', tick: 1260 }] } };
        w.settlements.push(site);
        const spot = { x: x - 2, y: y - 4 };
        const index = spot.y * w.width + spot.x;
        for (let i = index - 2; i <= index + 2; i++) {
          w.tiles[i].puddle = .4;
          w.landscape.channels[i] = .72;
        }
        w.landscape.patches.push({ kind: 'mushroom', index: index + w.width },
          { kind: 'grass', index: index + w.width - 1, water: .12 });
        w.coevolution.heron = { x: x - 2, y: y - 7 };
        w.tiles[(y - 7) * w.width + x - 2].terrain = 'water';
        for (const patch of w.coevolution.patches) patch.midges = .9;
        const before = JSON.stringify(w);
        const canvas = document.createElement('canvas');
        const renderer = createRenderer(canvas, { compact });
        renderer.render(w, 0);
        const first = canvas.toDataURL();
        renderer.render(w, 0);
        const info = document.createElement('div');
        for (const p of [c, spot, site, { x: x - 2, y }]) inspect(w, info, { open() {} }, p);
        return { stable: first === canvas.toDataURL() && JSON.stringify(w) === before,
          caption: describeAction(w), detail: info.textContent, image: first };
      }, viewport.width < 384);
      assert.ok(result.stable);
      assert.match(result.detail, /広場/);
      assert.match(result.detail, /夜も光る草/);
      assert.match(result.detail, /小川/);
      assert.match(result.detail, /今の使い道　貯蔵小屋/);
      assert.match(result.detail, /日目から 雨宿り小屋/);
      assert.match(result.caption, /広場/);
      await writeFile(resolve(output, 'living-garden-' + viewport.width + '.png'), Buffer.from(result.image.split(',')[1], 'base64'));
      checks.push({ width: viewport.width, caption: result.caption });
    } finally { await context.close(); }
  }
  assert.deepEqual(errors, []);
  return checks;
}
