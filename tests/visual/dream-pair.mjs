import assert from 'node:assert/strict';
import { currentDream } from '../../src/character/personality.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { stepWorld } from '../../src/simulation/world.js';
import { garden53 } from '../support/previous-garden.js';
import { savedWorld } from './saved-garden.mjs';
import { waitUntil } from '../support/wait-until.js';

// 庭の花や宝物の桃色を拾わないよう、実画面の雲の外枠を先に探す。
async function inspectDream(page, layout) {
  const boxes = layout.figures.map(({ id, bounds }) => ({ id, ...bounds }));
  const facts = await page.locator('#garden').evaluate((canvas, boxes) => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const rgb = i => (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    const rect = canvas.getBoundingClientRect(), scale = rect.width / width;
    const screen = (x, y) => ({ x: rect.left + x * scale, y: rect.top + y * scale });
    const ui = [...document.querySelectorAll('.garden-caption, #observation-panel, #controls > *, .notice-stack > *')]
      .flatMap(el => [...el.getClientRects()]);
    const touches = (box, x, y, size) => x < box.left + box.width && x + size > box.left
      && y < box.top + box.height && y + size > box.top;
    const edge = [];
    for (let i = 0; i < pixels.length; i += 4) {
      if (rgb(i) === 0x635786) edge.push({ x: i / 4 % width, y: Math.floor(i / 4 / width) });
    }
    const top = Math.min(...edge.map(p => p.y));
    const cloud = edge.filter(p => p.y < top + 30);
    const left = Math.min(...cloud.map(p => p.x)), right = Math.max(...cloud.map(p => p.x));
    const visible = edge.every(({ x, y }) => {
      const p = screen(x, y);
      return p.x >= 0 && p.y >= 0 && p.x + scale <= innerWidth && p.y + scale <= innerHeight
        && !ui.some(box => touches(box, p.x, p.y, scale));
    });
    const clear = edge.every(({ x, y }) => !boxes.some(box => touches(box, x, y, 1)));
    const centers = boxes.filter(b => b.id === 1 || b.id === 2)
      .map(b => ({ id: b.id, ...screen(b.left + b.width / 2, b.top + b.height / 2) }));
    const tappable = centers.every(p => document.elementFromPoint(p.x, p.y) === canvas);
    let pink = 0, red = 0, flowerX = 0, fruitX = 0;
    for (let y = top; y < top + 30; y++) for (let x = left; x <= right; x++) {
      const color = rgb((y * width + x) * 4);
      if (color === 0xffb6d8) { pink++; flowerX += x; }
      if (color === 0xe86450) { red++; fruitX += x; }
    }
    const firstLeft = centers.find(p => p.id === 1).x < centers.find(p => p.id === 2).x;
    return { width: right - left + 1, pink, red, clear, visible, centers, tappable,
      aligned: firstLeft === (flowerX / pink < fruitX / red) };
  }, boxes);
  assert.equal(facts.width, 57, '二人の夢が一つの横長の雲に入る');
  assert(facts.pink && facts.red, '1号の桃色の花と2号の赤い実が同時に見える');
  assert(facts.aligned, '桃色の花と木の実が二人の寝ている順に並ぶ');
  assert(facts.visible, '雲と泡が画面に収まり、操作に重ならない');
  assert(facts.clear, '雲と泡が仲間の姿に重ならない');
  assert(facts.tappable, 'どちらの子の中心も庭を押せる');
  return facts;
}

export async function dreamPairCase(isolatedPage, screenshot, width) {
  const world = stepWorld(garden53({ seed: 'となりの夢11' }), 4198);
  const [first, second] = world.characters;
  assert.deepEqual([currentDream(first), currentDream(second)], ['flower', 'fruit']);
  assert.equal(first.personality.flowerDreamColor, '#ffb6d8');
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, {
    world, hasTouch: compact, reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const caption = page.locator('#current-action');
    const check = async (actorId, pattern) => {
      assert.match(await caption.textContent(), pattern);
      assert.match(await page.locator('#garden').getAttribute('aria-label'), pattern);
      return inspectDream(page, gardenSceneLayout(world, { compact, actorId }));
    };
    const original = /1号.*花.*2号.*実/;
    const scene = await check(1, original);
    await screenshot(page, 'dream-pair-' + width);
    const pixels = () => page.locator('#garden').evaluate(canvas => canvas.toDataURL());
    const before = await pixels();
    await page.keyboard.press('h');
    assert(await caption.isHidden());
    if (compact) await page.clock.runFor(96);
    await page.keyboard.press('h');
    assert(await pixels() === before, '同じ時刻の再描画と動きを減らす設定で寝姿と夢が一致');
    const { x, y } = scene.centers.find(p => p.id === 2);
    if (compact) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    if (await page.locator('[data-actor="2"]').isVisible()) await press('[data-actor="2"]');
    assert.equal(await page.locator('#sheet-title').textContent(), 'ぴかりん2号');
    await press('#close-sheet');
    await check(2, /2号.*実.*1号.*花/);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const saved = await savedWorld(page, { away: true });
    assert(JSON.stringify(saved) === JSON.stringify(world), '観察と切替で世界・日記・乱数が変わらない');
    await page.reload({ waitUntil: 'load' });
    await waitUntil(() => page.evaluate(() => document.body.classList.contains('observing')), '二人の夢を再開できません。');
    await page.clock.runFor(32);
    assert(JSON.stringify(await savedWorld(page)) === JSON.stringify(saved), '睡眠途中の再開で世界・乱数が一致');
    await check(1, original);
    return scene;
  } finally { await context.close(); }
}
