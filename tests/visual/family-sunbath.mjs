import assert from 'node:assert/strict';
import { stepWorld } from '../../src/simulation/world.js';
import { garden53 } from '../support/previous-garden.js';
import { savedWorld } from './saved-garden.mjs';

export async function familySunbathCase(isolatedPage, screenshot, width) {
  // 計算版53で生まれたばかりの3号。1号との間に2号が入り、狭幅で見切れやすい。
  const world = stepWorld(garden53({ climate: 'dry' }), 7220);
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  try {
    const caption = page.locator('#current-action');
    assert.match(await caption.textContent(), /1号.*子の3号と、両手にひかり/);
    const facts = await page.locator('#garden').evaluate(async (canvas, { world, compact }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const { SUNBATH_EXPERIENCE_GAIN } = await import('/src/character/sunlight.js');
      const before = JSON.stringify(world);
      const layout = gardenSceneLayout(world, { compact });
      const figures = layout.figures.filter(f => f.familySunbath);
      const box = canvas.getBoundingClientRect(), scale = box.width / canvas.width;
      const caption = document.getElementById('current-action').getBoundingClientRect();
      const positions = figures.map(({ id, bounds }) => {
        const left = box.left + bounds.left * scale, right = left + bounds.width * scale;
        const top = box.top + bounds.top * scale, bottom = top + bounds.height * scale;
        return { id, left, right, top, bottom, visible: left >= 0 && right <= innerWidth
          && top >= 0 && bottom <= caption.top };
      });
      const target = document.createElement('canvas');
      const renderer = createRenderer(target, { compact });
      const ctx = target.getContext('2d');
      function frames(time) {
        const shots = figures.map(() => new Set());
        for (let i = 0; i < 8; i++) {
          const w = structuredClone(world);
          for (const { id } of figures) w.characters.find(a => a.id === id).character.light += i * SUNBATH_EXPERIENCE_GAIN / 8;
          const state = JSON.stringify(w);
          renderer.render(w, time);
          if (JSON.stringify(w) !== state) throw new Error('日光浴の描画で世界が変わった');
          figures.forEach(({ point, scale }, j) => {
            const x = Math.round(point.x + layout.offsetX - 17 * scale);
            const y = Math.round(point.y + layout.offsetY - 18 * scale);
            shots[j].add(ctx.getImageData(x, y, Math.round(34 * scale), Math.round(10 * scale)).data.join());
          });
        }
        return shots.map(set => set.size);
      }
      return { positions, moving: frames(1000), still: frames(0), unchanged: JSON.stringify(world) === before };
    }, { world, compact });
    assert.equal(facts.positions.length, 2);
    assert.ok(facts.positions.every(f => f.visible), JSON.stringify(facts.positions));
    assert.ok(facts.moving.every(n => n >= 3), JSON.stringify(facts.moving));
    assert.deepEqual(facts.still, [1, 1]);
    assert.ok(facts.unchanged);
    assert.deepEqual(await savedWorld(page), world);
    await screenshot(page, 'family-sunbath-' + width);
    return facts;
  } finally { await context.close(); }
}
