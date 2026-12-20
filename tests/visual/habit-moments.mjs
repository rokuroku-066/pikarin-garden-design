import assert from 'node:assert/strict';
import { TICK_MS } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { previousGarden } from '../support/previous-garden.js';

async function sparkCounts(page) {
  return page.evaluate(async () => {
    const { drawPikarin } = await import('/src/rendering/pikarin.js');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 52;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const counts = [];
    for (const habit of ['bow', 'pillow', 'fruit', 'hop']) {
      for (const doubleHabit of [false, true]) {
        let peaks = 0, glowing = false;
        for (let habitTicks = 0; habitTicks < 12; habitTicks++) {
          const paint = habitLight => {
            ctx.clearRect(0, 0, 52, 52);
            drawPikarin(ctx, 26, 47, { habit, habitTicks, doubleHabit, habitLight,
              action: habit === 'pillow' ? 'sleep' : habit === 'fruit' ? 'eat' : 'idle',
              carrying: habit === 'fruit' ? 'fruit' : null });
            return new Uint32Array(ctx.getImageData(0, 0, 52, 52).data.buffer);
          };
          const lit = paint(100), dim = paint(0);
          const active = lit.some((v, i) => v !== dim[i]);
          if (!glowing && active) peaks++;
          glowing = active;
        }
        counts.push(peaks);
      }
    }
    return counts;
  });
}

async function replay(page, world) {
  return page.evaluate(async w => {
    const { habitStyleFor } = await import('/src/character/family-habits.js');
    const { paintHabitMoment } = await import('/src/rendering/habit-portraits.js');
    const { createRenderer } = await import('/src/rendering/renderer.js');
    const canvas = document.createElement('canvas');
    const garden = document.createElement('canvas');
    const renderer = createRenderer(garden, { compact: innerWidth < 384 });
    const before = JSON.stringify(w);
    const actor = w.characters[0], item = actor.personality.habitMoments.bow;
    const paint = () => {
      paintHabitMoment(canvas, actor, 'bow', item, habitStyleFor(w, actor, 'bow'), w.config);
      return canvas.toDataURL();
    };
    const first = paint();
    renderer.render(w, 0);
    renderer.render(w, 1000);
    if (first !== paint() || before !== JSON.stringify(w)) return null;
    // 当時の花が消え、今は別の天気になっても、以前の空と花を描ける。
    w.flowers.length = 0;
    w.weather = 'rain';
    return paint() === first ? first : null;
  }, world);
}

export async function habitMomentsCase(isolatedPage, screenshot, width) {
  // 旧地図で覚えた実の持ち上げと、再開直後に覚える花へのおじぎを比べる。
  const world = stepWorld(previousGarden(createWorld()), 5999);
  const [actor] = world.characters;
  // 習得後に光に還った仲間の画面でも同じ絵を確認するため寿命までの時間だけ短縮。
  actor.ageTicks = actor.lifespan - 6;
  const compact = width < 384;
  const { context, page } = await isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const content = page.locator('#sheet-content');
    const tab = name => press(content.getByRole('button', { name, exact: true }));
    const bow = content.locator('.habit-moment[data-habit="bow"]');
    const fruit = content.locator('.habit-moment[data-habit="fruit"]');
    const picture = () => bow.locator('canvas').evaluate(c => c.toDataURL());
    const counts = await sparkCounts(page);
    assert.deepEqual(counts, [1, 2, 1, 2, 1, 2, 1, 1]);
    await press(page.locator('#memories'));
    await tab('癖と宝物');
    assert.equal(await bow.count(), 0);
    assert.match(await fruit.textContent(), /二度.*3日目の昼.*晴れ/);
    await page.clock.runFor(TICK_MS);
    assert.match(await bow.textContent(), /ぺこり.*さんご色.*3日目の夕方.*くもり/);
    assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth));
    const original = await picture();
    stepWorld(world);
    const remembered = await replay(page, world);
    assert(remembered === original, '背景と花は記録から再現し、描画で世界や乱数を変えない');
    assert.equal(await bow.locator('canvas').evaluate(c => c.getAnimations().length > 0), !compact);
    await bow.scrollIntoViewIfNeeded();
    await screenshot(page, 'habit-moment-' + width);
    await fruit.scrollIntoViewIfNeeded();
    await screenshot(page, 'habit-fruit-' + width);
    await press(bow.getByRole('button', { name: '覚えた場所' }));
    assert.match(await page.locator('#message').textContent(), /1号.*おじぎを覚えた場所/);
    await press(page.locator('#follow'));
    await page.clock.runFor(5 * TICK_MS);
    await press(page.locator('#memories'));
    await tab('家系図');
    await press(content.locator('.kin-tree + details summary'));
    await press(content.locator('.kin-tree + details button').filter({ hasText: 'ぴかりん1号' }));
    assert.match(await content.locator('article').textContent(), /光に還った/);
    assert.equal(await picture(), original, '親の思い出は光に還った後も同じ絵');
    await bow.scrollIntoViewIfNeeded();
    await screenshot(page, 'habit-past-' + width);
    return { counts };
  } finally { await context.close(); }
}
