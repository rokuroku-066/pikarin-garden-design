import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function rainRipplesCase(page, output) {
  const samples = await page.evaluate(async () => {
    const { createWorld } = await import('/src/simulation/world.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const { loadPikarinSprites } = await import('/src/rendering/pikarin.js');
    await loadPikarinSprites();
    // 地図の右下まで池を広げ、岸から2マス以上離れた水面で雨粒だけの差を測る。
    const pond = createWorld({ seed: '水の庭', terrain: 'waterside' });
    pond.tick = 720;
    pond.weather = 'rain';
    pond.hydrology.level = .8;
    for (let y = pond.height - 12; y < pond.height; y++) {
      for (let x = pond.width - 16; x < pond.width; x++) {
        Object.assign(pond.tiles[y * pond.width + x], { terrain: 'water', shade: 0 });
      }
    }
    const shaded = structuredClone(pond);
    for (const cell of shaded.tiles) if (cell.terrain === 'water') cell.shade = 1;
    const before = JSON.stringify(pond);
    const diff = (a, b) => a.reduce((sum, p, i) => sum + Number(p !== b[i]), 0);
    return [false, true].map(compact => {
      const tile = compact ? 8 : 12;
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const ctx = canvas.getContext('2d');
      const render = (world, time) => {
        const { worldBounds: { left, top } } = renderer.render(world, time);
        const x = left + (pond.width - 13) * tile, y = top + (pond.height - 9) * tile;
        return new Uint32Array(ctx.getImageData(x, y, 13 * tile, 9 * tile).data.buffer);
      };
      const still = render(pond, 0);
      const rings = time => {
        const water = render(shaded, time);
        return render(pond, time).map((p, i) => p === water[i] ? 0 : 1);
      };
      const early = rings(400);
      const scene = canvas.toDataURL();
      const late = rings(2100);
      const replay = diff(still, render(JSON.parse(before), 0));
      const stable = before === JSON.stringify(pond);
      const clear = structuredClone(pond), cloudyShade = structuredClone(shaded);
      clear.weather = cloudyShade.weather = 'cloudy';
      return { compact, scene, replay, stable, changed: diff(early, late),
        rain: early.reduce((n, p) => n + p, 0), cloudy: diff(render(clear, 400), render(cloudyShade, 400)) };
    });
  });
  for (const sample of samples) {
    const size = sample.compact ? 'compact' : 'normal';
    await writeFile(resolve(output, `rain-ripples-${size}.png`), Buffer.from(sample.scene.split(',')[1], 'base64'));
    delete sample.scene;
    assert.ok(sample.stable, '描画で世界や乱数を変えない');
    assert.ok(sample.rain > 0 && sample.changed > 0, '木陰で波紋が減り、1.7秒後には別の配置になる');
    assert.equal(sample.cloudy, 0, '雨がやめば水面に雨粒の差が残らない');
    assert.equal(sample.replay, 0, '再開時も動きを減らした表示を再現する');
  }
  return samples;
}
