import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function seasonViewsCase(page, output) {
  const result = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
    const { inspect } = await import('/src/ui/inspection.js');
    const { restoreWorld } = await import('/src/persistence/storage.js');
    const world = createWorld();
    const canvas = document.createElement('canvas'), renderer = createRenderer(canvas);
    const { offsetX, offsetY, tile } = gardenSceneLayout(world);
    const sheet = document.createElement('canvas');
    sheet.width = 9 * 96;
    sheet.height = 9 * 84;
    const ctx = sheet.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const frames = [], differences = [];
    let stable = true;
    function frame(x, y, time = 0) {
      const before = JSON.stringify(world);
      renderer.render(world, time);
      const picture = canvas.toDataURL();
      const restored = restoreWorld(JSON.parse(before));
      if (restored.error) throw new Error(restored.error);
      renderer.render(restored.world, time);
      stable &&= before === JSON.stringify(world) && picture === canvas.toDataURL();
      const left = offsetX + x * tile, top = offsetY + y * tile;
      ctx.drawImage(canvas, left, top, 96, 84, frames.length % 3 * 288, Math.floor(frames.length / 3) * 252, 288, 252);
      const pixels = new Uint32Array(canvas.getContext('2d').getImageData(left, top, 96, 84).data.buffer);
      if (frames.length % 3) differences.push(pixels.filter((v, i) => frames.at(-1)[i] !== v).length);
      frames.push(pixels);
    }
    world.tick = 600;
    const info = document.createElement('div');
    const tree = world.trees[0];
    const refresh = inspect(world, info, { open() {} }, tree);
    for (const fruit of [1.09, 1.32, 1.8]) {
      tree.fruit = fruit;
      refresh();
      frame(tree.x - 4, tree.y - 6);
    }
    const point = { x: 44, y: 32 };
    const at = (x, y) => world.tiles[y * world.width + x];
    const field = [[43, 32], [44, 32], [45, 32], [45, 33], [46, 33], [47, 33], [45, 31], [45, 30]];
    for (const age of [2, 8, 13]) {
      for (const [x, y] of field) at(x, y).plume = { kind: x > 44 ? 'silver' : 'gold', age };
      frame(40, 29);
      if (age === 8) inspect(world, info, { open() {} }, point);
    }
    world.tick = 1800;
    for (const [x, y] of field) {
      delete at(x, y).plume;
      at(x, y).lightGrass = { strength: x === 43 ? 1 : .8, color: x > 44 ? '#9ddfff' : '#ffb6d8' };
    }
    frame(40, 29, 1);
    frame(40, 29, 2600);
    delete at(45, 32).lightGrass;
    frame(40, 29, 2600);
    // 同じ寸法の房を反転・移動・再着色し、横線をそのまま描いた結果と比べる。
    const { drawBushLeaves } = await import('/src/rendering/bush-flowers.js');
    const layer = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const cached = layer(), direct = layer();
    const lines = {
      set fillStyle(value) { direct.fillStyle = value; },
      fillRect: direct.fillRect.bind(direct),
    };
    const colors = ['#233d1d', '#387745', '#599d34', '#99c046', '#dcd161'];
    for (const [i, radius] of [2, 5, 17, 17, 5, 2].entries()) {
      for (const reverse of [true, false]) {
        const shape = { x: 24 + i * 46, y: reverse ? 40 : 95, rx: radius, ry: radius + 1, reverse };
        drawBushLeaves(cached, shape, colors);
        drawBushLeaves(lines, shape, colors);
      }
      colors.reverse();
    }
    if (cached.canvas.toDataURL() !== direct.canvas.toDataURL()) throw new Error('葉の再利用で画素が変化');
    return { stable, differences, text: info.textContent, image: sheet.toDataURL() };
  });
  await writeFile(resolve(output, 'season-views.png'), Buffer.from(result.image.split(',')[1], 'base64'));
  assert.ok(result.stable);
  assert.match(result.text, /熟した実 1個/);
  assert.match(result.text, /金の穂が熟しています/);
  assert.ok(result.differences.every(n => n > 20), JSON.stringify(result.differences));
  return { differences: result.differences };
}
