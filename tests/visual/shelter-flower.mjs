import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';
import { garden53 } from '../support/previous-garden.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

// 実際の雨宿りで二人の頭上だけを読む。庭の小花や足元の花あかりは数えない。
async function checkFlower(page, world, region, color, flowerId) {
  return page.evaluate(async ({ w, region, color, flowerId }) => {
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    const renderer = createRenderer(canvas, { compact: innerWidth < 384 });
    const paint = source => {
      renderer.render(source, 1000);
      return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    };
    const petals = context => {
      const pixels = context.getImageData(...region).data;
      const rgb = parseInt(color.slice(1), 16);
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]) === rgb) count++;
      }
      return count;
    };
    const before = JSON.stringify(w);
    const other = structuredClone(w);
    // 色も場所も同じでも、片方の記憶が別の株なら浮かばない。
    other.characters[1].personality.flowerVisits.find(visit => visit.id === flowerId).id = other.nextFlowerId++;
    paint(w);
    const first = paint(w);
    const shared = petals(ctx);
    paint(other);
    const separate = petals(ctx);
    const again = paint(w);
    return { shared, separate, live: petals(document.querySelector('#garden').getContext('2d')),
      unchanged: before === JSON.stringify(w), identical: first.every((pixel, i) => pixel === again[i]) };
  }, { w: world, region, color, flowerId });
}

export async function shelterFlowerCase(isolatedPage, screenshot, width) {
  // 1号と2号がそれぞれさんご色の花を眺め、同じ木の下で雨宿りしてひと息つく。
  const world = stepWorld(garden53(), 3545);
  const compact = width < 384;
  const layout = gardenSceneLayout(world, { compact });
  const pair = layout.figures.filter(figure => [1, 2].includes(figure.id));
  const x = layout.offsetX + Math.round((pair[0].point.x + pair[1].point.x) / 2);
  const y = Math.floor(Math.min(...pair.map(figure => figure.bounds.top)));
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const caption = page.locator('#current-action');
    assert.match(await caption.textContent(), /ぴかりん1号.*2号と、あのさんご色の花を思い出しています/);
    const checks = await checkFlower(page, world, [x - 14, y - 24, 29, 24], '#ff9588', layout.sharedFlower.id);
    assert(checks.unchanged && checks.identical, '同時刻の再描画で世界・乱数・画素が一致する');
    assert(checks.shared > 0 && checks.live > 0, '二人の頭上に覚えている色の花が浮かぶ');
    assert.equal(checks.separate, 0);
    await screenshot(page, 'shelter-flower-' + width);
    await press('#companions');
    await press('[data-actor="2"]');
    await press('#close-sheet');
    assert.match(await caption.textContent(), /ぴかりん2号.*1号と、あのさんご色の花を思い出しています/);
    const box = await page.locator('#garden').boundingBox();
    for (const { point } of pair) {
      const center = box.x + (layout.offsetX + point.x) * box.width / layout.pixelWidth;
      assert(center > 0 && center < width, '静止中の交代でも二人の顔が画面に残る');
    }
    await screenshot(page, 'shelter-flower-partner-' + width);
    return checks;
  } finally { await context.close(); }
}
