import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

export async function sizeInheritanceCase(isolatedPage, output) {
  const world = stepWorld(createWorld({ seed: 'こもれび19' }), 4 * TICKS_PER_DAY);
  const { context, page } = await isolatedPage({ width: 1280, height: 960 }, { world, reducedMotion: 'reduce' });
  try {
    await page.locator('#pause').click();
    await page.locator('#companions').click();
    await page.locator('[data-actor="3"]').click();
    await page.getByRole('button', { name: '家系図', exact: true }).click();
    const tree = page.locator('.kin-tree');
    const heights = await tree.locator('.member-portrait').evaluateAll(icons => icons.map(canvas => {
      const { width, height } = canvas;
      const pixels = new Uint32Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer);
      return Math.floor(pixels.findLastIndex(Boolean) / width) - Math.floor(pixels.findIndex(Boolean) / width) + 1;
    }));
    assert.deepEqual(heights, [40, 37, 43, 24], '標準と小柄の親、大柄の子と生まれたばかりの孫');
    for (const [id, expected] of [[3, '大柄（突然変異）'], [4, '大柄（3号ゆずり）']]) {
      if (id === 4) await tree.locator('[data-kin="4"]').click();
      await tree.getByText('生まれ持った特徴').click();
      assert.equal(await tree.locator('.traits dd').nth(2).textContent(), expected);
      await tree.locator('.traits').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(output, 'family-size-' + id + '.png') });
    }
    return { heights };
  } finally { await context.close(); }
}

export async function appearanceCase(isolatedPage, output) {
  // 最初の子に両親にないふた葉が現れる庭。親の一人が光に還った後で再開する。
  const world = stepWorld(createWorld({ seed: 'peach3' }), 2 * TICKS_PER_DAY);
  const [first, visitor, child] = world.characters;
  visitor.ageTicks = visitor.lifespan - 1;
  stepWorld(world);
  const { context, page } = await isolatedPage({ width: 375, height: 800 }, { world });
  try {
    await page.locator('#pause').click();
    await page.locator('#companions').click();
    await page.locator('[data-actor="' + child.id + '"]').click();
    await page.getByRole('button', { name: '家系図', exact: true }).click();
    const tree = page.locator('.kin-tree');
    await tree.getByText('生まれ持った特徴').click();
    assert.deepEqual((await tree.locator('.traits dd').allTextContents()).slice(0, 3),
      ['薄い橙（1号ゆずり）', 'ふた葉（突然変異）', '標準（1号ゆずり）']);
    assert.ok(await tree.evaluate(el => el.scrollWidth <= el.clientWidth));
    await tree.locator('.traits').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'family-mutation-375.png') });
    const { image, ...checks } = await page.evaluate(async ({ hue, appearance: founder }) => {
      const { drawPikarin, pikarinScale } = await import('/src/rendering/pikarin.js');
      const looks = [founder, { cheek: 'peach', mark: 'dots', size: 'small' },
        { cheek: 'coral', mark: 'leaves', size: 'large' }, { cheek: 'honey', mark: 'star', size: 'medium' }];
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 52;
      const ctx = sprite.getContext('2d', { willReadFrequently: true });
      function frame({ scale = 1, ...pose }, appearance) {
        ctx.clearRect(0, 0, 52, 52);
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 26, 47);
        drawPikarin(ctx, 0, 0, appearance ? { ...pose, hue, appearance } : pose);
        ctx.restore();
        return new Uint32Array(ctx.getImageData(0, 0, 52, 52).data.buffer);
      }
      const same = (a, b) => a.every((v, i) => v === b[i]);
      const baby = pikarinScale(0);
      const poses = [{}, { emotion: 'joy' }, { action: 'sleep' },
        { scale: baby }, { scale: baby, action: 'sleep', visualTime: 2800 }];
      for (const facing of ['front', 'right', 'left', 'back']) {
        for (const pose of poses) {
          const options = { ...pose, facing };
          const label = JSON.stringify(options);
          const base = frame(options);
          if (!same(base, frame(options, founder))) throw new Error('初代の姿が変わりました ' + label);
          const cheeks = [base], marks = [base];
          for (const look of looks.slice(1)) {
            const cheek = frame(options, { ...founder, cheek: look.cheek });
            const mark = frame(options, { ...founder, mark: look.mark });
            if (facing === 'back' ? !same(cheek, base) : cheeks.some(other => same(cheek, other))) {
              throw new Error('頬の描き分けが不正です ' + look.cheek + label);
            }
            if (marks.some(other => same(mark, other))) throw new Error('模様が区別できません ' + look.mark + label);
            cheeks.push(cheek);
            marks.push(mark);
            // 二つを同時に描いても互いを隠さず、輪郭からはみ出さない。
            const both = frame(options, look);
            if (both.some((v, i) => Boolean(v) !== Boolean(base[i])
              || (mark[i] !== base[i] && cheek[i] !== base[i])
              || v !== (mark[i] === base[i] ? cheek[i] : mark[i]))) {
              throw new Error('頬と模様の合成が不正です ' + look.mark + label);
            }
          }
        }
      }
      for (const look of looks.slice(1)) {
        const left = frame({ facing: 'left' }, look), right = frame({ facing: 'right' }, look);
        if (left.some((v, i) => v !== right[i + 51 - 2 * (i % 52)])) throw new Error('横顔が左右反転していません');
      }

      // 足元をそろえて、左から初代、小柄な子、大柄な子、標準の子を並べる。
      const rows = [{}, { facing: 'right' }, { facing: 'back' },
        { petting: { smile: true, lift: 1, rise: 4 } }, { action: 'sleep' }, { age: 0 }];
      const sheet = document.createElement('canvas');
      sheet.width = looks.length * 52 * 4;
      sheet.height = rows.length * 52 * 4;
      const ink = sheet.getContext('2d');
      ink.fillStyle = '#cee3b1';
      ink.fillRect(0, 0, sheet.width, sheet.height);
      ink.imageSmoothingEnabled = false;
      ink.scale(4, 4);
      rows.forEach(({ age, ...pose }, row) => looks.forEach((look, column) => {
        const scale = pikarinScale(age, look.size);
        const pixels = frame({ ...pose, scale }, look);
        if (row === 0) {
          const head = Math.floor(pixels.findIndex(Boolean) / 52);
          const foot = Math.floor(pixels.findLastIndex(Boolean) / 52) + 1;
          if (foot !== 47 || foot - head !== [40, 37, 43, 40][column]) {
            throw new Error('体格と足元の位置が合いません ' + look.size);
          }
        }
        ink.drawImage(sprite, column * 52, row * 52);
      }));
      return { image: sheet.toDataURL(), looks, poses: poses.length };
    }, first.traits);
    await writeFile(resolve(output, 'appearance.png'), Buffer.from(image.split(',')[1], 'base64'));
    return checks;
  } finally { await context.close(); }
}
