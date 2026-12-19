import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { createWorld } from '../../src/simulation/world.js';
import { RESPONSE_TICKS, socialAction } from '../../src/character/social.js';
import { validateWorld } from '../../src/persistence/storage.js';

export async function pettingCase(isolatedPage, output, width) {
  const world = createWorld();
  world.progress.tutorial = 'done';
  socialAction(world, { type: 'pet' }, true);
  world.tick += Math.floor(RESPONSE_TICKS / 2);
  assert.deepEqual(validateWorld(world), { ok: true });
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    assert.match(await page.locator('#current-action').textContent(), /なでられて/);
    await page.screenshot({ path: resolve(output, 'petting-' + width + '.png') });
    const { sheet, ...checks } = await page.evaluate(async ({ world, compact, ticks }) => {
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const { gardenSceneLayout } = await import('/src/rendering/scene-layout.js');
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const before = JSON.stringify(world);
      const scenes = [world, structuredClone(world)];
      const child = scenes[1];
      child.characters[0].ageTicks = 0;
      child.characters[0].traits.sociality = 0.8;
      child.character.x = child.characters[0].character.x = world.width - 1;
      child.character.y = child.characters[0].character.y = 0;
      const strip = document.createElement('canvas');
      strip.width = 44 * ticks * 3;
      strip.height = 44 * scenes.length * 3;
      const ink = strip.getContext('2d');
      ink.imageSmoothingEnabled = false;
      const frames = scenes.map((scene, row) => {
        const layout = gardenSceneLayout(scene, { compact });
        const x = layout.characterPoint.x + layout.offsetX - 22;
        const y = layout.characterPoint.y + layout.offsetY - 42;
        const ctx = canvas.getContext('2d');
        const pictures = new Set();
        const stills = new Set();
        const feet = new Set();
        for (let i = 0; i < ticks; i++) {
          const response = { kind: 'pet', until: scene.tick + ticks - i };
          const view = { ...scene, social: { ...scene.social, response } };
          renderer.render(view, 0, null, { layout });
          stills.add(ctx.getImageData(x, y, 44, 44).data.join());
          renderer.render(view, 1000, null, { layout });
          if (x < 0 || y < 0 || x + 44 > canvas.width || y + 44 > canvas.height) throw new Error('枠が地図外です');
          pictures.add(ctx.getImageData(x, y, 44, 44).data.join());
          feet.add(ctx.getImageData(x + 13, y + 39, 18, 3).data.join());
          ink.drawImage(canvas, x, y, 44, 44, i * 132, row * 132, 132, 132);
        }
        if (feet.size !== 1 || stills.size !== 1) throw new Error('足元または静止中の姿が変わりました');
        return pictures.size;
      });
      return { frames, unchanged: before === JSON.stringify(world), sheet: strip.toDataURL() };
    }, { world, compact, ticks: RESPONSE_TICKS });
    await writeFile(resolve(output, 'petting-frames-' + width + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
    assert.ok(checks.unchanged);
    assert.ok(checks.frames.every(count => count >= 3));
    return checks;
  } finally {
    await context.close();
  }
}
