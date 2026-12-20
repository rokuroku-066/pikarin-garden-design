import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function seedDriftCase(page, output) {
  const cases = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { ENVIRONMENT_INTERVAL } = await import('/src/core/config.js');
    const { releaseFlowerSeeds, seedDrift } = await import('/src/simulation/dispersal.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    return [false, true].map(compact => {
      const world = createWorld();
      world.weather = 'sunny';
      world.trees = []; world.bushes = [];
      const parent = world.flowers[0];
      Object.assign(parent, { x: 32, y: 20, phase: 'seed' });
      world.progress.wind = 0;
      releaseFlowerSeeds(world, parent);
      const seed = world.flowerSeeds[0];
      world.flowerSeeds = [seed];
      world.tiles[seed.y * world.width + seed.x].grass = 0;
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const sheet = document.createElement('canvas');
      const frames = 5, size = 32;
      sheet.width = frames * size * 5; sheet.height = size * 5;
      const g = sheet.getContext('2d');
      g.imageSmoothingEnabled = false;
      const tile = compact ? 8 : 12;
      let changed = false;
      const render = time => {
        const before = JSON.stringify(world);
        const { worldBounds } = renderer.render(world, time);
        changed ||= before !== JSON.stringify(world);
        const x = worldBounds.left + (seed.x + .5) * tile - 9;
        const y = worldBounds.top + (seed.y + .5) * tile - 21;
        return { x, y, pixels: new Uint32Array(ctx.getImageData(x, y, size, size).data.buffer) };
      };
      const abscissae = [], colors = [];
      world.tick = 600;
      const still = render(0);
      for (let step = 0; step < ENVIRONMENT_INTERVAL; step++) {
        world.tick = 600 + step;
        const { x, y, pixels } = render(1000);
        if (!(step % (ENVIRONMENT_INTERVAL / frames))) {
          g.drawImage(canvas, x, y, size, size, sheet.height * step * frames / ENVIRONMENT_INTERVAL, 0, sheet.height, sheet.height);
        }
        world.flowerSeeds = [];
        const ground = render(1000).pixels;
        world.flowerSeeds = [seed];
        const xs = [];
        pixels.forEach((pixel, i) => {
          if (pixel !== ground[i]) xs.push(i % size);
          const rgb = (pixel & 255) * 65536 + (pixel & 65280) + ((pixel >>> 16) & 255);
          if (rgb === parseInt(seed.heritage.color.slice(1), 16)) colors.push(step);
        });
        abscissae.push(Math.min(...xs));
      }
      const end = render(0);
      world.tick = 600;
      return { compact, changed, abscissae, colors: new Set(colors).size, frame: sheet.toDataURL(),
        expected: seedDrift(world, seed).dx * tile, still: still.pixels.every((p, i) => end.pixels[i] === p) };
    });
  });
  for (const sample of cases) {
    await writeFile(resolve(output, 'seed-drift-' + (sample.compact ? 'compact' : 'normal') + '.png'),
      Buffer.from(sample.frame.split(',')[1], 'base64'));
    delete sample.frame;
  }
  for (const { abscissae, expected, changed, still, colors } of cases) {
    assert.ok(!changed && still, '描画で世界を変えず、動きの軽減時は種を止める');
    assert.ok(Math.abs(abscissae.at(-1) - abscissae[0] - expected) <= 1, JSON.stringify(cases));
    assert.ok(abscissae.every((x, i) => !i || x >= abscissae[i - 1]), '風下へ少しずつ移動する');
    assert.equal(colors, abscissae.length, '綿毛に花色が見える');
  }
  return cases;
}
