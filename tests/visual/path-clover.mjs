import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';

export async function pathCloverCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  world.tick = 600; // 正午。朝夕の光が白い花の色を変えない時刻で比較する。
  world.progress.tutorial = 'done';
  const area = { x: world.character.x - 4, y: world.character.y + 1, width: 9, height: 4 };
  const sites = [];
  // 寝床の手前を回る道に草が戻った状態を、追従画面の中に作る。
  for (let dx = 0; dx < area.width; dx++) {
    const dy = Math.min(dx, area.width - dx - 1, area.height - 1);
    const index = (area.y + dy) * world.width + area.x + dx;
    const cell = world.tiles[index];
    if (cell.terrain !== 'land') continue;
    Object.assign(cell, { visits: 4, wear: 0.1, grass: 1, moisture: 1, puddle: 0, shallow: 0 });
    sites.push(index);
  }
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, reducedMotion: 'reduce' });
  try {
    const checks = await page.evaluate(async ({ w, sites, area }) => {
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const compact = innerWidth < 384;
      const { tile, offsetX, offsetY } = gardenSceneLayout(w, { compact });
      const left = offsetX + area.x * tile, top = offsetY + area.y * tile;
      const read = ctx => ctx.getImageData(left, top, area.width * tile, area.height * tile).data;
      const live = read(document.querySelector('#garden').getContext('2d'));
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      const renderer = createRenderer(canvas, { compact });
      const render = source => {
        renderer.render(source, 0);
        return read(ctx);
      };
      const control = patch => {
        const copy = structuredClone(w);
        for (const index of sites) Object.assign(copy.tiles[index], patch);
        return render(copy);
      };
      const before = JSON.stringify(w);
      render(w);
      const first = render(w);
      const plain = control({ visits: 0 });
      const dry = control({ moisture: 0 });
      const path = control({ wear: 0.6 });
      const recovered = control({ wear: 0 });
      const again = render(w);
      // 訪問履歴のない同じ草地にはなかった白い花びらだけを数える。
      const white = (pixels, i) => pixels[i] === 255 && pixels[i + 1] === 251 && pixels[i + 2] === 237;
      const highlights = pixels => {
        const spots = [];
        for (let i = 0; i < pixels.length; i += 4) if (white(pixels, i) && !white(plain, i)) spots.push(i);
        return spots;
      };
      const spots = highlights(first);
      return { highlights: spots.length, dry: highlights(dry).length, path: highlights(path).length,
        recovered: highlights(recovered).length, sameFlowers: spots.join() === highlights(live).join(),
        unchanged: before === JSON.stringify(w), identical: first.every((value, i) => value === again[i]) };
    }, { w: world, sites, area });
    assert(checks.highlights > 0, '何度か通った湿った草地にシロツメクサの白い花が見える');
    assert.equal(checks.dry, 0, '乾いた草地では白い花を出さない');
    assert.equal(checks.path, 0, '踏み固めた道には咲かない');
    assert.equal(checks.recovered, 0, '跡が消えた草地には残らない');
    assert(checks.sameFlowers, '保存から再開した追従画面でも同じ位置に咲く');
    assert(checks.unchanged && checks.identical, '再描画で世界・通行記録・乱数・画素を変えない');
    await screenshot(page, 'path-clover-' + width);
    return checks;
  } finally { await context.close(); }
}
