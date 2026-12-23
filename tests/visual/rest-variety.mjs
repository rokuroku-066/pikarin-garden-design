import assert from 'node:assert/strict';
import { TICK_MS, TICKS_PER_DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { saveOnLeave } from './saved-garden.mjs';

// 標準の庭の真夜中直前から、初代が実際に目を覚ますまでを見届ける。
export async function overnightSleepCase(isolatedPage, screenshot, width) {
  const start = TICKS_PER_DAY * 3 / 4 - 6;
  const world = stepWorld(createWorld(), start);
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    const caption = page.locator('#current-action');
    const time = page.locator('#world-time');
    assert.match(await time.textContent(), /夜 23:/);
    assert.match(await caption.textContent(), /夢/);
    await screenshot(page, 'rest-night-sleep-' + width);

    // 通し実行で最初の起床を探し、ブラウザではその1 tick手前まで夢が続くことを確かめる。
    while (world.character.action === 'sleep' && world.tick < TICKS_PER_DAY + 200) stepWorld(world);
    assert.ok(world.tick >= TICKS_PER_DAY, '夜中に目を覚まさない');
    assert.notEqual(world.character.action, 'sleep', '朝に目を覚ます');
    for (let tick = start; tick < world.tick - 1; tick += 6) {
      await page.clock.fastForward(Math.min(6, world.tick - 1 - tick) * TICK_MS);
      assert.match(await caption.textContent(), /夢/);
    }
    await screenshot(page, 'rest-before-waking-' + width);
    await page.clock.fastForward(TICK_MS);
    assert.match(await time.textContent(), /朝/);
    assert.ok((await caption.textContent()).endsWith(describeAction(world)), '起床後の字幕が次の行動と一致');
    assert.equal(await page.locator('#speed').textContent(), '1倍');
    await screenshot(page, 'rest-morning-' + width);
    const saved = await saveOnLeave(page);
    assert.deepEqual(saved, world, '等速で朝まで進めても世界・字幕に使った記録・乱数が一致');
    return { tick: saved.tick, action: saved.character.action, speed: saved.config.speed };
  } finally { await context.close(); }
}

export async function restVarietyCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const start = { x: 2, y: 12 };
  world.tick = 601;
  world.weather = 'rain';
  Object.assign(world.character, start, { previousX: start.x, previousY: start.y, action: 'shelter', intent: 'shelter',
    target: start, actionTicks: 79, lastDecisionTick: world.tick - 79, energy: 100 });
  Object.assign(world.trees[0], start);
  updateShade(world);
  world.flowers = world.flowers.filter(f => f.x > 7);
  tileAt(world, 0, 13).puddle = 0.9;
  assert.deepEqual(validateWorld(world), { ok: true });
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    const caption = page.locator('#current-action');
    const capture = async (stage, pattern) => {
      assert.match(await caption.textContent(), pattern);
      assert.match(await page.locator('#garden').getAttribute('aria-label'), pattern);
      await screenshot(page, 'rest-puddle-' + stage + '-' + width);
    };
    await capture('start', /雨宿り/);
    await page.clock.fastForward(2 * TICK_MS);
    await page.clock.fastForward(TICK_MS + 80);
    await capture('walk', /水たまりのそばへ寄り道/);
    await page.clock.fastForward(2 * TICK_MS);
    await page.clock.fastForward(4 * TICK_MS);
    await capture('inspect', /水たまりを眺めています/);

    const saved = await saveOnLeave(page);
    assert.deepEqual(saved, stepWorld(world, 9), '同じ9tickの通し実行と世界・乱数が一致');
    const c = saved.character;
    assert.equal(c.action, 'inspect');
    assert.equal(c.inspectKind, 'puddle');
    assert.equal(saved.stats.steps, 2);
    assert.equal(c.x, 0);
    assert.equal(c.y, 12);
    const { characterBounds, tile, offsetX, offsetY } = gardenSceneLayout(saved);
    const target = { left: offsetX, top: offsetY + 13 * tile, width: tile, height: tile };
    const visible = await page.locator('#garden').evaluate((canvas, boxes) => {
      const rect = canvas.getBoundingClientRect(), scale = rect.width / canvas.width;
      const labels = [...document.querySelectorAll('#observation-panel, #tools, .garden-caption')];
      return boxes.every(b => {
        const left = rect.left + b.left * scale, right = left + b.width * scale;
        const top = rect.top + b.top * scale, bottom = top + b.height * scale;
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && labels.every(node => {
          const box = node.getBoundingClientRect();
          return right <= box.left || left >= box.right || bottom <= box.top || top >= box.bottom;
        });
      });
    }, [characterBounds, target]);
    assert.ok(visible, '本人と観察先が画面内に収まり、字幕や道具と重ならない');
    return { tick: saved.tick, x: c.x, y: c.y, visible };
  } finally { await context.close(); }
}

export async function restingTourCase(isolatedPage, screenshot, width, kind = 'pond') {
  const pond = kind === 'pond';
  const world = pond ? createWorld({ terrain: 'waterside' }) : createWorld();
  world.tick = pond ? 1701 : 201;
  world.weather = pond ? 'rain' : 'sunny';
  const c = world.character;
  Object.assign(c, { action: 'sleep', intent: 'sleep', target: { x: c.x, y: c.y },
    actionTicks: 0, lastDecisionTick: world.tick });
  if (!pond) {
    c.energy = 8;
    for (let x = 38; x <= 42; x++) for (let y = 27; y <= 29; y++) {
      const tile = tileAt(world, x, y);
      if (tile.terrain === 'land') Object.assign(tile, { grass: .65, plume: { kind: 'gold', age: 8 } });
    }
  }
  assert.deepEqual(validateWorld(world), { ok: true });
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    const caption = page.locator('#current-action');
    await page.locator('#settings').click();
    await page.getByRole('button', { name: '自動観察', exact: true }).click();
    await page.clock.runFor(48);
    const sleeping = await caption.textContent();
    assert.match(sleeping, /眠っています/);
    const frame = () => page.locator('#garden').evaluate(canvas => {
      const { x, y } = canvas.getBoundingClientRect();
      return { x, y };
    });
    const bed = await frame();
    for (let i = 0; i < 26; i++) await page.clock.fastForward(6 * TICK_MS);
    // 視点が動く前後は実際にフレームを描き、字幕と画面の両方が切り替わることを確かめる。
    await page.clock.runFor(12 * TICK_MS);
    const expected = pond ? /雨粒.*池/ : /金の穂/;
    assert.match(await caption.textContent(), expected);
    assert.match(await page.locator('#garden').getAttribute('aria-label'), expected);
    const distance = p => Math.hypot(p.x - bed.x, p.y - bed.y);
    assert.ok(distance(await frame()) > 40, '紹介する景色に向かって画面が移動する');
    await screenshot(page, 'rest-tour-' + kind + '-' + width);
    for (let i = 0; i < 3; i++) await page.clock.fastForward(6 * TICK_MS);
    await page.clock.runFor(12 * TICK_MS);
    assert.equal(await caption.textContent(), sleeping);
    assert.ok(distance(await frame()) < 10, '寝床に視点が戻る');
    await screenshot(page, 'rest-tour-back-' + kind + '-' + width);
    const saved = await saveOnLeave(page);
    assert.deepEqual(saved, stepWorld(world, 198), '視点が変わっても世界と乱数は同じ');
    return { tick: saved.tick, action: saved.character.action };
  } finally { await context.close(); }
}
