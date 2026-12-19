import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function treasureShelfCase(isolatedPage, output, width) {
  const { page, context } = await isolatedPage({ width, height: 800 });
  try {
    const { image, ...result } = await page.evaluate(async compact => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const w = createWorld();
      w.tick = 600;
      w.trees = []; w.bushes = []; w.flowers = [];
      w.character.x = 2;
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const sheet = document.createElement('canvas');
      sheet.width = 3 * 64 * 5;
      sheet.height = 36 * 5;
      const out = sheet.getContext('2d');
      out.imageSmoothingEnabled = false;
      const colors = ['#ff9588', '#9ddfff', '#c6a1ff'];
      function paint(world, actor, frame) {
        const before = JSON.stringify(world);
        const layout = gardenSceneLayout(world, { compact, actorId: actor.id });
        renderer.render(world, 100, null, { layout });
        if (JSON.stringify(world) !== before) throw Error('宝物台の描画で世界が変化');
        const x = layout.offsetX + Math.round((w.nest.x + .5) * layout.tile);
        const y = layout.offsetY + Math.round((w.nest.y + .7) * layout.tile);
        if (frame !== undefined) out.drawImage(canvas, x - 32, y - 20, 64, 36, frame * 320, 0, 320, 180);
        const data = canvas.getContext('2d').getImageData(x - 23, y - 9, 46, 17).data;
        return new Uint32Array(data.buffer);
      }
      const first = w.characters[0];
      for (const [i, color] of colors.entries()) {
        const owner = i ? structuredClone(first) : first;
        if (i) { owner.id = w.population.nextId++; w.characters.push(owner); }
        owner.treasures.items = ['stone', 'leaf', 'petal'].map((kind, j) => ({
          kind, x: 3, y: 3, tick: 3 * i + j + 1, ...(kind === 'petal' && { color }),
        }));
        if (!i) paint(w, first, 0);
      }
      const together = paint(w, first, 1);
      const changed = a => a.filter((v, i) => v !== together[i]).length;
      const focused = w.characters.map(actor => changed(paint(w, actor)));
      const reloaded = JSON.parse(JSON.stringify(w));
      const restored = changed(paint(reloaded, first));
      w.characters.at(-1).treasures.viewing = { kind: 'petal', until: w.tick + 12 };
      const held = paint(w, first, 2);
      const petals = pixels => colors.map(color => {
        const rgba = Uint8Array.from(color.slice(1).match(/../g).concat('ff'), pair => parseInt(pair, 16));
        const target = new Uint32Array(rgba.buffer)[0];
        return pixels.filter(value => value === target).length;
      });
      return { focused, restored, displayed: petals(together), resting: petals(held), image: sheet.toDataURL() };
    }, width < 384);
    await writeFile(resolve(output, 'treasure-shelf-' + width + '.png'), Buffer.from(image.split(',')[1], 'base64'));
    assert.deepEqual(result.focused, [0, 0, 0]);
    assert.equal(result.restored, 0);
    assert.ok(result.displayed.every(Boolean));
    assert.ok(result.resting[0] && result.resting[1] && !result.resting[2]);
    return result;
  } finally { await context.close(); }
}
