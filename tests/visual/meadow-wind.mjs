import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function meadowWindCase(page, output) {
  const cases = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    const difference = (a, b) => a.reduce((sum, value, i) => sum + Number(value !== b[i]), 0);
    return [false, true].map(compact => {
      // 昼の明るさで追加草地を観察。地図端の1マスは隣からの草先を含むため除く。
      const world = createWorld();
      world.tick = 720;
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d');
      const tile = compact ? 8 : 12;
      const x = world.width - 16, y = world.height - 12;
      const render = time => {
        const { worldBounds } = renderer.render(world, time);
        return new Uint32Array(ctx.getImageData(worldBounds.left + (x + 1) * tile,
          worldBounds.top + (y + 1) * tile, 14 * tile, 10 * tile).data.buffer);
      };
      const before = JSON.stringify(world);
      const still = render(0), a = render(400);
      const frame = canvas.toDataURL();
      const b = render(2000);
      const replay = difference(a, render(400));
      const reduced = difference(still, render(0));
      const unchanged = before === JSON.stringify(world);
      for (let j = y; j < world.height; j++) {
        for (let i = x; i < world.width; i++) world.tiles[j * world.width + i].wear = 1;
      }
      return { compact, frame, changed: difference(a, b), total: a.length, replay, reduced, unchanged,
        path: difference(render(400), render(2000)) };
    });
  });
  for (const sample of cases) {
    const size = sample.compact ? 'compact' : 'normal';
    await writeFile(resolve(output, `meadow-wind-${size}.png`), Buffer.from(sample.frame.split(',')[1], 'base64'));
    delete sample.frame;
    assert.ok(sample.changed > 0 && sample.changed < sample.total, '草原の一部だけに波が届く');
    assert.equal(sample.path, 0, '道に風の波を出さない');
    assert.equal(sample.replay, 0, '同じ表示時刻で草地の画素を再現する');
    assert.equal(sample.reduced, 0, '動きを減らした草地を保つ');
    assert.ok(sample.unchanged, '描画で世界や乱数を変えない');
  }
  return cases;
}
