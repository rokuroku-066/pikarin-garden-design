import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function trailAndPetalsCase(page, output) {
  const samples = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { createWorld } = await import('/src/simulation/world.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    return [false, true].map(compact => {
      const w = createWorld();
      w.trees = [];
      w.bushes = [];
      w.flowers = w.flowers.slice(0, 3);
      const tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      const sheet = document.createElement('canvas');
      sheet.width = tile * 12 * 5;
      sheet.height = tile * 5 * 5 * 4;
      const g = sheet.getContext('2d');
      g.imageSmoothingEnabled = false;
      const render = () => {
        const before = JSON.stringify(w);
        const bounds = renderer.render(w, 0).worldBounds;
        if (before !== JSON.stringify(w)) throw new Error('描画で庭が変化');
        return { x: bounds.left + 31.5 * tile, y: bounds.top + 23 * tile };
      };
      function frame(row) {
        const { x, y } = render();
        g.drawImage(canvas, x, y, tile * 12, tile * 5, 0, row * tile * 25, sheet.width, tile * 25);
        return Array.from({ length: 3 }, (_, i) =>
          new Uint32Array(ctx.getImageData(x + (2 + 4 * i) * tile - 8, y + 2 * tile - 8, 16, 16).data.buffer));
      }
      const differences = (a, b) => a.map((pixels, j) => pixels.filter((p, i) => p !== b[j][i]).length);
      const common = w.flowers[0].heritage;
      w.flowers.forEach((plant, i) => {
        Object.assign(plant, { phase: 'bloom', progress: .45, x: 33 + i * 4, y: 25, vitality: 1,
          heritage: { ...common, color: '#ff9588', flowerCluster: .5, bloomTime: ['day', 'any', 'night'][i] } });
        w.tiles[plant.y * w.width + plant.x].shade = 0;
      });
      function compare(tick, row) {
        w.tick = tick;
        const flowers = w.flowers;
        w.flowers = flowers.map(f => ({ ...f, heritage: { ...f.heritage, bloomTime: 'any' } }));
        const control = frame(row);
        w.flowers = flowers;
        return differences(frame(row), control);
      }
      const day = compare(600, 0), night = compare(1800, 1);
      w.flowers = [];
      w.fireflies = [0, 1, 2].map(id => ({ id, x: 33 + 4 * id, y: 25, phase: 'glow', age: 100 }));
      const plain = frame(2);
      w.fireflies.forEach(({ x, id }) => {
        w.tiles[26 * w.width + x].flowerGlow = { color: ['#ff9588', '#9ddfff', '#c6a1ff'][id], strength: 1 };
      });
      const lit = frame(3);
      const repeated = differences(lit, frame(3));
      return { compact, day, night, colors: differences(lit, plain), repeated, image: sheet.toDataURL() };
    });
  });
  for (const sample of samples) {
    const { compact, day, night, colors, repeated, image } = sample;
    await writeFile(resolve(output, 'trail-petals-' + (compact ? 'compact' : 'normal') + '.png'),
      Buffer.from(image.split(',')[1], 'base64'));
    delete sample.image;
    assert.ok(!day[0] && !day[1] && day[2] > 0 && night[0] > 0 && !night[1] && !night[2], JSON.stringify(sample));
    assert.ok(colors.every(n => n > 0) && !repeated.some(Boolean), JSON.stringify(sample));
  }
  return samples;
}
