import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createWorld } from '../../src/simulation/world.js';
import { habitStyle } from '../../src/character/personality.js';
import { validateWorld } from '../../src/persistence/storage.js';

export async function personalityCase(isolatedPage, output, width) {
  const world = createWorld();
  world.tick = 1600;
  world.progress.tutorial = 'done';
  Object.assign(world.character, {
    action: 'sleep', intent: 'sleep', actionTicks: 30, target: { x: world.nest.x, y: world.nest.y },
  });
  world.personality.dream = 'butterfly';
  for (const kind of Object.keys(world.personality.practice)) {
    world.personality.practice[kind] = habitStyle(world, kind).threshold;
  }
  world.treasures.items = [
    { kind: 'stone', x: 12, y: 14, tick: 40 },
    { kind: 'leaf', x: 11, y: 13, tick: 400 },
    { kind: 'petal', x: 14, y: 15, tick: 800, color: '#ff9588' },
  ];
  assert.deepEqual(validateWorld(world), { ok: true });
  const compact = width < 384;
  const { context, page } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    assert.match(await page.locator('#current-action').textContent(), /蝶に乗って空を飛ぶ夢/);
    await page.screenshot({ path: resolve(output, 'dream-' + width + '.png') });
    await press(page.locator('#memories'));
    await press(page.getByRole('button', { name: '癖と宝物' }));
    const content = page.locator('#sheet-content');
    assert.equal(await content.locator('.treasure-shelf canvas').count(), 3);
    assert.equal(await content.locator('.habit-note').count(), 4);
    assert.ok(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.screenshot({ path: resolve(output, 'treasures-' + width + '.png') });
    await press(content.getByRole('button', { name: /花びらを拾った場所/ }));
    assert.match(await page.locator('#message').textContent(), /花びらを拾った場所（15, 16）/);

    const result = await page.evaluate(async ({ world, compact }) => {
      const { drawPikarin } = await import('/src/rendering/pikarin.js');
      const { createRenderer } = await import('/src/rendering/renderer.js');
      const canvas = document.createElement('canvas');
      const renderer = createRenderer(canvas, { compact });
      const paint = w => {
        renderer.render(w, 1000);
        return canvas.toDataURL();
      };
      const before = JSON.stringify(world);
      const first = paint(world);
      const dreams = [null, 'butterfly', 'flower', 'play', 'fruit'].map(dream =>
        paint({ ...world, personality: { ...world.personality, dream } }));
      const shelf = first !== paint({ ...world, treasures: { ...world.treasures, items: [] } });
      const same = first === paint(world) && JSON.stringify(world) === before;
      const sheet = document.createElement('canvas');
      sheet.width = 7 * 52;
      sheet.height = 6 * 52;
      const ink = sheet.getContext('2d');
      ink.fillStyle = '#cee3b1';
      ink.fillRect(0, 0, sheet.width, sheet.height);
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 52;
      const ctx = sprite.getContext('2d');
      function frame(options, i, j) {
        ctx.clearRect(0, 0, 52, 52);
        drawPikarin(ctx, 26, 47, options);
        ink.drawImage(sprite, i * 52, j * 52);
        return sprite.toDataURL();
      }
      const faces = ['front', 'left', 'right', 'back'].map((facing, j) => {
        const moods = [null, 'joy', 'shy', 'surprise', 'proud', 'sad', 'sleepy'];
        return new Set(moods.map((emotion, i) => frame({ facing, emotion }, i, j))).size;
      });
      const gestures = [
        { habit: 'hop', action: 'walk' }, { habit: 'fruit', action: 'eat', carrying: 'fruit' },
        { habit: 'pillow', action: 'sleep' }, { habit: 'bow', action: 'inspect' },
      ].map((options, i) => frame({ ...options, doubleHabit: false, habitTicks: 1 }, i, 4)
        !== frame({ ...options, doubleHabit: true, habitTicks: 1 }, i, 5));
      return { same, shelf, dreams: new Set(dreams).size, faces, gestures, sheet: sheet.toDataURL() };
    }, { world, compact });
    const { sheet, ...checks } = result;
    await writeFile(resolve(output, 'expressions-' + width + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
    assert.deepEqual(checks, { same: true, shelf: true, dreams: 5, faces: [7, 7, 7, 7], gestures: [true, true, true, true] });
    return checks;
  } finally {
    await context.close();
  }
}
