import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

export async function parentApproachCase(isolatedPage, screenshot, width) {
  // 1号のそばに到着した3号。
  const world = stepWorld(createWorld({ climate: 'dry' }), 5430);
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  try {
    for (const selector of ['#companions', '[data-actor="3"]', '#close-sheet']) {
      await page.locator(selector).click();
      await page.clock.runFor(20);
    }
    assert.match(await page.locator('#current-action').textContent(), /3号.*親の1号のそばで、ばんざい/);
    const facts = await page.locator('#garden').evaluate(async (canvas, { world, compact }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const before = JSON.stringify(world);
      const scene = gardenSceneLayout(world, { compact, actorId: 3 });
      const child = scene.figures.find(f => f.focused);
      const parent = scene.figures.find(f => f.id === child.approach.partnerId);
      const box = canvas.getBoundingClientRect(), ratio = box.width / canvas.width;
      const caption = document.getElementById('current-action').getBoundingClientRect();
      const visible = [child, parent].every(({ bounds }) => {
        const x = box.left + bounds.left * ratio, y = box.top + bounds.top * ratio;
        return x >= 0 && x + bounds.width * ratio <= innerWidth && y >= 0 && y + bounds.height * ratio <= caption.top;
      });
      const target = document.createElement('canvas');
      const renderer = createRenderer(target, { compact });
      const ctx = target.getContext('2d');
      const x = scene.offsetX + child.point.x, y = scene.offsetY + child.point.y;
      function frames(time) {
        const shots = [new Set(), new Set(), new Set()];
        for (const tick of [3, 5, 7, 11]) {
          const w = structuredClone(world);
          w.characters.find(a => a.id === 3).character.actionTicks = tick;
          const layout = gardenSceneLayout(w, { compact, actorId: 3 });
          // 狭幅では親の体が左手にかかる。親子の配置を確定してから、手足の画素比較だけ子に絞る。
          layout.figures = layout.figures.filter(figure => figure.focused);
          const snapshot = JSON.stringify(w);
          renderer.render(w, time, null, { layout });
          if (JSON.stringify(w) !== snapshot) throw new Error('親子の描画で世界が変わった');
          // 左右の手と足を別々に比較する。
          shots[0].add(ctx.getImageData(x - 14, y - 19, 7, 14).data.join());
          shots[1].add(ctx.getImageData(x + 7, y - 19, 7, 14).data.join());
          shots[2].add(ctx.getImageData(x - 6, y - 4, 12, 4).data.join());
        }
        return shots.map(set => set.size);
      }
      return { visible, moving: frames(1000), still: frames(0), unchanged: before === JSON.stringify(world) };
    }, { world, compact });
    assert.ok(facts.visible && facts.unchanged);
    assert.ok(facts.moving[0] >= 3 && facts.moving[1] >= 3, JSON.stringify(facts));
    assert.equal(facts.moving[2], 1);
    assert.deepEqual(facts.still, [1, 1, 1]);
    assert.deepEqual(await savedWorld(page), world);
    await screenshot(page, 'parent-approach-' + width);
    return facts;
  } finally { await context.close(); }
}
