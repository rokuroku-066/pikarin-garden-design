import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function pondAndPollenCase(isolatedPage, output, width) {
  const { page, context } = await isolatedPage({ width, height: 800 });
  try {
    const result = await page.evaluate(async compact => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const world = createWorld();
      world.tick = 720;
      const canvas = document.createElement('canvas'), renderer = createRenderer(canvas, { compact });
      const tile = compact ? 8 : 12;
      const ctx = canvas.getContext('2d');
      const sheet = document.createElement('canvas');
      sheet.width = 960;
      sheet.height = 520;
      const out = sheet.getContext('2d');
      out.imageSmoothingEnabled = false;
      const before = JSON.stringify(world);
      const draw = (w, time = 0) => {
        const checkpoint = JSON.stringify(w);
        const { worldBounds } = renderer.render(w, time);
        if (JSON.stringify(w) !== checkpoint) throw Error('描画で世界を変更');
        return worldBounds;
      };
      const { left, top } = draw(world);
      const pixels = () => new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
      const day = pixels();
      const lake = world.tiles.flatMap((t, i) => t.terrain === 'water' ? [i] : []);
      const x = left + Math.min(...lake.map(i => i % world.width)) * tile - tile;
      const y = top + Math.floor(lake[0] / world.width) * tile - tile;
      for (const [i, tick] of [720, 1800].entries()) {
        world.tick = tick;
        draw(world);
        out.drawImage(canvas, x, y, tile * 12, tile * 10, i * 480, 0, 480, 400);
      }
      // 岸の草や地色を変えず、池の中だけを木陰にして葉を消す。
      world.tick = 720;
      for (const i of lake) world.tiles[i].shade = 1;
      draw(world);
      const shade = pixels();
      let leaves = 0;
      for (let i = 0; i < day.length; i++) if (day[i] !== shade[i]) {
        const tx = Math.floor((i % canvas.width - left) / tile);
        const ty = Math.floor((Math.floor(i / canvas.width) - top) / tile);
        if (tx < 0 || tx >= world.width || world.tiles[ty * world.width + tx]?.terrain !== 'water') {
          throw Error('浮き葉が岸を越えた');
        }
        leaves++;
      }
      draw(JSON.parse(before));
      if (!pixels().every((value, i) => day[i] === value)) throw Error('再開後の水面に差');
      // 花を訪れた直後の蝶を同じ場所に置き、羽・花粉に現れた差だけを検出する。
      const b = { x: 8, y: 8, id: 0, phase: 'wander', lastFlowerId: null, visitTicks: 0 };
      world.butterflies = [b];
      world.trees = []; world.bushes = [];
      const flower = world.flowers[0];
      const sx = left + Math.round((b.x + .5) * tile) - 20;
      const sy = top + Math.round((b.y + .5) * tile) - 17;
      let first, dust;
      const changes = [];
      for (const [i, color] of [null, '#ff9588', '#9ddfff', null].entries()) {
        if (color) {
          b.lastFlowerId = flower.id;
          flower.heritage.color = color;
        }
        if (i === 3) world.flowers.shift();
        draw(world);
        const crop = new Uint32Array(ctx.getImageData(sx, sy, 40, 20).data.buffer);
        out.drawImage(canvas, sx, sy, 40, 20, i * 240, 400, 240, 120);
        first ??= crop;
        if (i === 1) dust = crop;
        changes.push(crop.filter((value, j) => value !== (i === 2 ? dust : first)[j]).length);
      }
      return { leaves, changes, sheet: sheet.toDataURL() };
    }, width < 384);
    const { sheet, leaves, changes } = result;
    await writeFile(resolve(output, 'pond-pollen-' + width + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
    assert.ok(leaves > 0 && changes[1] > 0 && changes[2] > 0 && changes[3] === 0);
    return { leaves, changes };
  } finally {
    await context.close();
  }
}
