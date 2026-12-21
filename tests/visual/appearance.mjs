import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { coatTone } from '../../src/rendering/coat.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

export async function sizeInheritanceCase(isolatedPage, output) {
  // 代替わりの時刻は庭の暮らしで変わる。4号が生まれた朝の三世代を比べる。
  const world = createWorld({ seed: 'こもれび20' });
  for (let day = 0; day < 12 && world.population.nextId <= 4; day++) stepWorld(world, TICKS_PER_DAY);
  const newborn = world.characters.find(actor => actor.id === 4);
  assert.ok(newborn?.parents.includes(3) && newborn.ageTicks === 0, '3号の子が生まれた朝');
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
  // 最初の子が両親にない桃色の頬で生まれる庭。親の一人が光に還った後で再開する。
  const world = stepWorld(createWorld({ seed: 'こもれび0' }), 4 * TICKS_PER_DAY);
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
    const labels = await tree.locator('.traits dt').allTextContents();
    assert.deepEqual(labels.slice(0, 3), ['体の色', '頬の色', '体格']);
    assert.ok(!labels.includes('頭の模様'));
    const [coat, cheek, size] = await tree.locator('.traits dd').allTextContents();
    const { name, r, g, b } = coatTone(child.traits.hue);
    const sample = tree.locator('.traits .coat-color');
    assert.equal(coat.trim(), name);
    assert.ok(await sample.isVisible());
    assert.equal(await sample.evaluate(el => getComputedStyle(el).backgroundColor), `rgb(${r}, ${g}, ${b})`);
    assert.equal(cheek, '桃色（突然変異）');
    assert.match(size, /^(標準|小柄|大柄)（[12]号ゆずり）$/);
    assert.ok(await tree.evaluate(el => el.scrollWidth <= el.clientWidth));
    await tree.locator('.traits').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'family-mutation-375.png') });
    const { image, ...checks } = await page.evaluate(async ({ hue, appearance: founder }) => {
      const { drawPikarin, pikarinScale } = await import('/src/rendering/pikarin.js');
      const looks = [
        { hue, appearance: founder },
        { hue: 0.75, appearance: { cheek: 'peach', size: 'small' } },
        { hue: 0.25, appearance: { cheek: 'coral', size: 'large' } },
        { hue: 0.375, appearance: { cheek: 'honey', size: 'medium' } },
      ];
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 52;
      const ctx = sprite.getContext('2d', { willReadFrequently: true });
      function frame({ scale = 1, ...pose }, look) {
        ctx.clearRect(0, 0, 52, 52);
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 26, 47);
        drawPikarin(ctx, 0, 0, { ...pose, ...look });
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
          if (!same(base, frame(options, looks[0]))) throw new Error('初代の姿が変わりました ' + label);
          const cheeks = [base];
          for (const look of looks.slice(1)) {
            const { appearance } = look;
            const cheek = frame(options, { hue, appearance: { ...founder, cheek: appearance.cheek } });
            if (facing === 'back' ? !same(cheek, base) : cheeks.some(other => same(cheek, other))) {
              throw new Error('頬の描き分けが不正です ' + appearance.cheek + label);
            }
            cheeks.push(cheek);
            const colored = frame(options, look);
            if (same(colored, cheek) || colored.some((v, i) => Boolean(v) !== Boolean(base[i]))) {
              throw new Error('黄色の濃淡が出ないか、輪郭が変わりました ' + label);
            }
            if (!same(colored, frame(options, { ...look, appearance: { ...appearance, mark: 'star' } }))) {
              throw new Error('古い記録の模様が残っています ' + label);
            }
          }
        }
      }
      for (const look of looks.slice(1)) {
        const left = frame({ facing: 'left' }, look), right = frame({ facing: 'right' }, look);
        if (left.some((v, i) => v !== right[i + 51 - 2 * (i % 52)])) throw new Error('横顔が左右反転していません');
      }

      // 頭、背中、寝姿、なでた時に頬に寄せる手の内側で、濃い黄色から順に9段階を比べる。
      const smile = { petting: { smile: true, lift: 1, rise: 4 } };
      for (const [pose, x, y] of [[{}, 26, 13], [{ facing: 'back' }, 26, 13], [{ action: 'sleep' }, 26, 23],
        [smile, 13, 29], [smile, 38, 29]]) {
        let previous = 0;
        for (let step = 0; step < 9; step++) {
          frame(pose, { hue: 0.25 + step / 16 });
          const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
          if (r + g + b <= previous) throw new Error('黄色の濃淡が逆転または重複しました ' + [x, y, step]);
          previous = r + g + b;
        }
      }

      // 足元をそろえて、左から初代、小柄で淡い子、大柄で濃い子、標準でやや濃い子。
      const rows = [{}, { facing: 'right' }, { facing: 'back' }, smile, { action: 'sleep' }, { age: 0 }];
      const sheet = document.createElement('canvas');
      sheet.width = looks.length * 52 * 4;
      sheet.height = rows.length * 52 * 4;
      const ink = sheet.getContext('2d');
      ink.fillStyle = '#cee3b1';
      ink.fillRect(0, 0, sheet.width, sheet.height);
      ink.imageSmoothingEnabled = false;
      ink.scale(4, 4);
      rows.forEach(({ age, ...pose }, row) => looks.forEach((look, column) => {
        const scale = pikarinScale(age, look.appearance.size);
        const pixels = frame({ ...pose, scale }, look);
        if (row === 0) {
          const head = Math.floor(pixels.findIndex(Boolean) / 52);
          const foot = Math.floor(pixels.findLastIndex(Boolean) / 52) + 1;
          if (foot !== 47 || foot - head !== [40, 37, 43, 40][column]) {
            throw new Error('体格と足元の位置が合いません ' + look.appearance.size);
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
