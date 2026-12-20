import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function orchardCase(page, output) {
  const cases = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    return [false, true].map(compact => {
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const tile = compact ? 8 : 12;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const world = createWorld();
      world.tick = 700;
      world.bushes = []; world.flowers = [];
      const parent = world.trees[0];
      // 同じ枝ぶりのまま、葉幅の差と、根元の湿りだけの差を分けて比べる。
      const profiles = [[.15, .5], [.5, .5], [.85, .5], [.5, .15], [.5, .85]];
      world.trees = profiles.map(([leafWidth, moisture], i) => {
        const x = 4 + i * 9, y = 26;
        world.tiles[y * world.width + x].moisture = moisture;
        return { ...parent, id: i, x, y, growth: 1, fruit: 3, heritage: { ...parent.heritage, leafWidth } };
      });
      const sheet = document.createElement('canvas');
      const w = 9 * tile, h = 84, scale = 2;
      sheet.width = w * profiles.length * scale; sheet.height = h * 4 * scale;
      const g = sheet.getContext('2d');
      g.imageSmoothingEnabled = false;
      const seasons = [];
      for (const season of ['spring', 'summer', 'autumn', 'winter']) {
        world.config.season = season;
        const before = JSON.stringify(world);
        const { worldBounds } = renderer.render(world, 0);
        const scene = canvas.toDataURL();
        renderer.render(JSON.parse(before), 0);
        const y = worldBounds.top + Math.round(26.7 * tile) - h + 6;
        g.drawImage(canvas, worldBounds.left, y, w * profiles.length, h,
          0, seasons.length * h * scale, sheet.width, h * scale);
        // 樹冠中央の狭い範囲に一番多い色を、木ごとに取り出す。
        const tones = world.trees.map(tree => {
          const x = worldBounds.left + Math.round((tree.x + .5) * tile);
          const pixels = ctx.getImageData(x - 6, y + 32, 13, 12).data;
          const histogram = new Map();
          for (let i = 0; i < pixels.length; i += 4) {
            const color = Array.from(pixels.slice(i, i + 3)).join(',');
            histogram.set(color, (histogram.get(color) ?? 0) + 1);
          }
          return [...histogram].sort((a, b) => b[1] - a[1])[0][0];
        });
        seasons.push({ season, tones, unchanged: before === JSON.stringify(world), replay: scene === canvas.toDataURL() });
      }
      return { compact, seasons, frame: sheet.toDataURL() };
    });
  });
  for (const sample of cases) {
    await writeFile(resolve(output, 'orchard-' + (sample.compact ? 'compact' : 'normal') + '.png'),
      Buffer.from(sample.frame.split(',')[1], 'base64'));
    delete sample.frame;
  }
  for (const { seasons } of cases) {
    for (const { season, tones, unchanged, replay } of seasons) {
      assert.ok(unchanged && replay, '保存再開で同じ葉色を再現し世界・乱数を変えない');
      if (season === 'winter') continue;
      assert.equal(new Set(tones.slice(0, 3)).size, 3, JSON.stringify(cases));
      assert.notEqual(tones[3], tones[4], '同じ葉幅でも根元の湿りで変わる');
    }
  }
  return cases;
}
