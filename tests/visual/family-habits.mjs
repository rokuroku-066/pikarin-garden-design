import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { TICK_MS } from '../../src/core/config.js';
import { previousGarden } from '../support/previous-garden.js';

// コマ列を左右に分け、親と子の両方に動きがあることを画素で確かめる。
async function frameFacts(card) {
  return card.locator('.habit-frames canvas').evaluate(canvas => {
    const frame = canvas.closest('.habit-frames').getBoundingClientRect();
    const strip = canvas.getBoundingClientRect();
    const count = Math.round(strip.width / frame.width);
    const width = canvas.width / count;
    const ctx = canvas.getContext('2d');
    const movement = [0, width / 2].map(left => {
      const pixels = i => ctx.getImageData(i * width + left, 0, width / 2, canvas.height).data;
      const first = pixels(0);
      for (let i = 1; i < count; i++) {
        if (pixels(i).some((value, j) => value !== first[j])) return true;
      }
      return false;
    });
    return { count, movement, offset: Math.round((frame.left - strip.left) / frame.width),
      animated: canvas.getAnimations().some(animation => animation.playState === 'running') };
  });
}

async function checkHearts(open, world, captionPattern, expected, capture) {
  const first = await open(world);
  try {
    const { page } = first;
    const caption = page.locator('#current-action');
    assert.match(await caption.textContent(), captionPattern);
    const hearts = () => page.locator('#garden').evaluate(async canvas => {
      const { drawHeart } = await import('/src/rendering/expressions.js');
      const stamp = document.createElement('canvas').getContext('2d');
      drawHeart(stamp, 3, 3);
      const mark = new Uint32Array(stamp.getImageData(0, 0, 7, 7).data.buffer);
      const offsets = [];
      mark.forEach((color, i) => {
        if (color) offsets.push([Math.floor(i / 7) * canvas.width + i % 7, color]);
      });
      const ctx = canvas.getContext('2d');
      const pixels = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
      let count = 0;
      for (let i = 0; i < pixels.length; i++) if (offsets.every(([d, color]) => pixels[i + d] === color)) count++;
      return count;
    });
    assert.equal(await hearts(), expected);
    if (capture) await capture(page);
    await page.clock.runFor(8 * TICK_MS);
    assert.equal(await hearts(), 0);
    assert.doesNotMatch(await caption.textContent(), /見てたよ/);
  } finally { await first.context.close(); }
}

export async function familyHabitsCase(isolatedPage, screenshot, width) {
  const compact = width < 384;
  const open = world => isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  // 旧地図で実の持ち方を見た瞬間から再開し、拡張後も二人の頭上にハートを描く。
  await checkHearts(open, stepWorld(previousGarden(createWorld({ climate: 'dry' })), 5063), /1号.*3号.*実の持ち方/, 2,
    page => screenshot(page, 'family-watching-' + width));
  // おじぎを見た時、狭幅では子のハートが親の体に重なるため両方を隠す。字幕は残る。
  const world = stepWorld(previousGarden(createWorld({ climate: 'wet' })), 5153);
  await checkHearts(open, world, /1号.*3号.*おじぎ/, compact ? 0 : 2);
  stepWorld(world, 12788 - world.tick);
  const { page, context } = await open(world);
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const content = page.locator('#sheet-content');
    const fits = async () => assert(await content.evaluate(el => el.scrollWidth <= el.clientWidth),
      '親子の表示がパネルの幅に収まる');
    const bow = content.locator('.family-habit[data-habit="bow"]');
    const current = content.locator('.kin-tree > article > h3').first();
    await press(page.locator('#companions'));
    const child = content.locator('[data-actor="3"]');
    assert.equal(await child.locator('.relation').textContent(), '1号の子');
    await press(child);
    await press(content.getByRole('button', { name: '癖と宝物', exact: true }));
    assert.equal(await bow.count(), 0);
    await page.clock.runFor(TICK_MS);
    assert.match(await page.locator('#current-action').textContent(), /ぴかりん3号.*1号/);
    await bow.scrollIntoViewIfNeeded();
    assert.match(await bow.textContent(), /3日目.*6日目/);
    const frames = await frameFacts(bow);
    assert(frames.count > 1 && frames.movement.every(Boolean), 'おじぎを親子で見比べられる');
    assert.equal(frames.animated, !compact);
    if (compact) assert(frames.offset > 0 && frames.offset < frames.count, '動きを減らす時は代表コマで静止');
    await fits();
    await screenshot(page, 'family-habits-' + width);
    await press(bow.getByRole('button', { name: '1号の家系図', exact: true }));
    assert.match(await current.textContent(), /ぴかりん1号/);
    const link = content.locator('.kin-links [data-kin="3"]');
    assert(await link.locator('.member-portrait').isVisible());
    assert(await link.locator('.kin-flower').isVisible());
    await press(link);
    assert.match(await current.textContent(), /ぴかりん3号/);
    const parents = content.locator('.kin-links').first();
    assert.equal(await parents.locator('.member-portrait').count(), 2);
    assert.equal(await parents.locator('.kin-flower').count(), 2);
    assert(await parents.evaluate(el => el.children[0].offsetTop === el.children[1].offsetTop), '親2人を横に並べる');
    await fits();
    await screenshot(page, 'family-links-' + width);
    await bow.scrollIntoViewIfNeeded();
    assert.match(await bow.textContent(), /3日目.*6日目/);
    await screenshot(page, 'family-tree-habits-' + width);
    await press(bow.getByRole('button', { name: '見かけた場所', exact: true }));
    assert(await page.locator('#sheet').isHidden());
    assert.match(await page.locator('#message').textContent(), /3号.*1号.*おじぎ/);
    await press(page.locator('#follow'));
    await press(page.locator('#companions'));
    assert.equal(await content.locator('[data-actor="1"] .relation').textContent(), '3号の親');
    // 4号は3号と親を一人共有し、同時に3号の子でもある。
    assert.equal(await content.locator('[data-actor="4"] .relation').textContent(), '3号の子');
    await fits();
    await screenshot(page, 'family-relations-' + width);
    await press(content.locator('[data-actor="4"]'));
    await press(content.getByRole('button', { name: '癖と宝物', exact: true }));
    assert.match(await content.textContent(), /見かけたしぐさ.*おじぎ/);
    assert.equal(await bow.count(), 0, '親を見ただけの4号には習得後の比較を出さない');
    return frames;
  } finally { await context.close(); }
}
