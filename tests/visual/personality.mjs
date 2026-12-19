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
      const { drawPikarin, pikarinScale } = await import('/src/rendering/pikarin.js');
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
      sheet.width = 11 * 52;
      sheet.height = 6 * 52;
      const ink = sheet.getContext('2d');
      ink.fillStyle = '#cee3b1';
      ink.fillRect(0, 0, sheet.width, sheet.height);
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 52;
      const ctx = sprite.getContext('2d', { willReadFrequently: true });
      const sources = new Set();
      const draw = ctx.drawImage.bind(ctx);
      ctx.drawImage = (source, ...args) => {
        sources.add(source);
        draw(source, ...args);
      };
      function drawFrame(options) {
        ctx.clearRect(0, 0, 52, 52);
        drawPikarin(ctx, 26, 47, options);
      }
      function frame(options, i, j) {
        drawFrame(options);
        ink.drawImage(sprite, i * 52, j * 52);
        return sprite.toDataURL();
      }
      const moods = [null, 'joy', 'shy', 'surprise', 'proud', 'sad', 'sleepy'];
      const poses = [...moods.map(emotion => ({ emotion })), { emotion: 'gaze' },
        { visualTime: 4600 }, { action: 'eat' }, { action: 'sleep' }];
      const directions = ['front', 'left', 'right', 'back'];
      // 基本三面原稿を従来どおり足元(26,47)で52×52pxに描いたRGBA。顔・輪郭・左右反転を固定。
      const baseViews = {
        front: 'ea68d72df2a4be3e5e2e1bc423477ccb2ae2e91bfe0587d36880282eeea4092e',
        left: '1a2a1dc3e6dfb32b35b8a0536c7830e62bbe174013073edfdc8f8b357f28193d',
        right: '49488c0623f05afba4232d06abc34d29b842862379c7d70659da6afc2d7921ee',
        back: '7453cc8b09b29e58baa5c6c622b8c712c70f91b0871790db85128f33972a3d79',
      };
      // 頭上の呼吸の印を避けて中央の高さと接地面を比べる。
      function shape(options) {
        drawFrame(options);
        const column = new Uint32Array(ctx.getImageData(26, 0, 1, 52).data.buffer);
        const base = new Uint32Array(ctx.getImageData(0, 44, 52, 3).data.buffer);
        return { top: column.findIndex(Boolean), contact: base.filter(Boolean).length, base };
      }
      // 手と輪郭を避けて、低い位置に並ぶまぶたと口を確かめる。
      function checkEyelids(facing, scale) {
        ctx.clearRect(0, 0, 52, 52);
        ctx.save();
        ctx.translate(26, 47);
        ctx.scale(scale, scale);
        drawPikarin(ctx, 0, 0, { facing, action: 'sleep' });
        ctx.restore();
        function hasInk(x, y, w, h) {
          const left = 26 + Math.round((x - 22) * scale), top = 47 + Math.round((y - 42) * scale);
          const face = ctx.getImageData(left, top, Math.round(w * scale), Math.round(h * scale)).data;
          return face.some((v, i) => i % 4 === 0 && v < 140 && face[i + 3]);
        }
        const valid = facing === 'front' ? hasInk(9, 25, 7, 5) && hasInk(22, 25, 7, 5) && hasInk(15, 30, 8, 5)
          : facing === 'back' ? !hasInk(8, 21, 28, 11)
          : hasInk(9, 25, 5, 5) === (facing === 'left') && hasInk(30, 25, 5, 5) === (facing === 'right');
        if (!valid) throw new Error(`${facing}/${scale} の寝顔の位置が不正です`);
      }
      for (const facing of directions) {
        const standing = shape({ facing });
        const pixels = ctx.getImageData(0, 0, 52, 52).data;
        const digest = await crypto.subtle.digest('SHA-256', pixels);
        const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
        if (hash !== baseViews[facing]) throw new Error(`${facing} の普段の姿が基本原稿と異なります`);
        const asleep = shape({ facing, action: 'sleep' });
        const breath = shape({ facing, action: 'sleep', visualTime: 2800 });
        if (asleep.top <= standing.top || asleep.contact <= standing.contact) {
          throw new Error(`${facing} の寝姿で背が低くならないか、お腹が地面についていません`);
        }
        if (Math.abs(asleep.top - breath.top) !== 1 || !asleep.base.every((v, i) => v === breath.base[i])) {
          throw new Error(`${facing} の呼吸で背が動かないか、接地面がずれています`);
        }
        drawFrame({ facing, action: 'walk' });
        const walk = sprite.toDataURL();
        drawFrame({ facing, action: 'sleep', moving: true });
        if (sprite.toDataURL() !== walk) throw new Error(`${facing} で寝床への移動中に寝ています`);
        const bow = shape({ facing, habit: 'bow', habitTicks: 3, action: 'inspect' });
        if (bow.top >= asleep.top) throw new Error(`${facing} でおじぎが寝姿になっています`);
        for (const scale of [pikarinScale(0), pikarinScale(2400), 0.8, 1]) checkEyelids(facing, scale);
      }
      // 枕をたたくときも、奥の手だけを持ち上げてあごとお腹は地面に残す。
      const pillow = { facing: 'front', action: 'sleep', habit: 'pillow' };
      drawFrame({ ...pillow, habitTicks: 0 });
      const resting = ctx.getImageData(14, 0, 38, 52).data;
      const hand = ctx.getImageData(4, 36, 10, 12).data;
      drawFrame({ ...pillow, habitTicks: 2 });
      const raised = ctx.getImageData(4, 36, 10, 12).data;
      if (!ctx.getImageData(14, 0, 38, 52).data.every((v, i) => v === resting[i])
          || raised.every((v, i) => v === hand[i])) throw new Error('枕をたたく手と体の動きが不正です');
      const faces = directions.map((facing, j) => {
        const details = new Set();
        const frames = poses.map((pose, i) => {
          const image = frame({ facing, ...pose }, i, j);
          // 光や上下動を除いて目・口だけでも表情を区別できる。背中には顔を描かない。
          const { data } = ctx.getImageData(0, 0, 52, 52);
          const foot = Math.floor(data.findLastIndex((a, p) => p % 4 === 3 && a) / (52 * 4));
          const asleep = pose.action === 'sleep';
          if (asleep) {
            if (foot !== 46) throw new Error(`${facing} の寝姿で足元の基準点がずれています`);
            if (facing === 'back') return image;
          }
          const front = facing === 'front';
          const x = front ? (asleep ? 12 : 13) : facing === 'left' ? 10 : 25;
          const y = foot - (asleep ? 20 : 29);
          details.add(ctx.getImageData(x, y, front ? 25 : 17, 14).data.join(','));
          return image;
        });
        if (details.size !== (facing === 'back' ? 1 : poses.length)) {
          throw new Error(`${facing} の顔の描き分けが ${details.size} 種類`);
        }
        return new Set(frames.slice(0, moods.length)).size;
      });
      // 全体色・全方向・全表情を巡っても描画元を追加しない。
      for (let tone = 0; tone < 9; tone++) {
        for (const facing of directions) for (const pose of poses) {
          drawPikarin(ctx, 26, 47, { ...pose, facing, hue: tone / 8 });
        }
      }
      if (sources.size !== 2) throw new Error(`本体と表情のシートが ${sources.size} 枚`);
      const gestures = [
        { habit: 'hop', action: 'walk' }, { habit: 'fruit', action: 'eat', carrying: 'fruit' },
        { habit: 'pillow', action: 'sleep' }, { habit: 'bow', action: 'inspect' },
      ].map((options, i) => frame({ ...options, doubleHabit: false, habitTicks: 1 }, i, 4)
        !== frame({ ...options, doubleHabit: true, habitTicks: 1 }, i, 5));
      const preview = document.createElement('canvas');
      preview.width = sheet.width * 3;
      preview.height = sheet.height * 3;
      const view = preview.getContext('2d');
      view.imageSmoothingEnabled = false;
      view.drawImage(sheet, 0, 0, preview.width, preview.height);
      return { same, shelf, dreams: new Set(dreams).size, faces, gestures, sheet: preview.toDataURL() };
    }, { world, compact });
    const { sheet, ...checks } = result;
    await writeFile(resolve(output, 'expressions-' + width + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
    assert.deepEqual(checks, { same: true, shelf: true, dreams: 5, faces: [7, 7, 7, 7], gestures: [true, true, true, true] });
    return checks;
  } finally {
    await context.close();
  }
}
