import assert from 'node:assert/strict';
import { baseHabitStyle } from '../../src/character/family-habits.js';
import { TICK_MS, TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

// 1→3→4→5号の四人。1号が光に還った後、5号が食事のしぐさも覚える。
function family() {
  const world = createWorld();
  world.tick = 10 * TICKS_PER_DAY;
  const [first] = world.characters;
  world.characters.push({ ...structuredClone(first), id: 2, origin: 'visitor' });
  for (const id of [3, 4, 5]) {
    const bornTick = (id - 2) * 3 * TICKS_PER_DAY;
    world.characters.push({ ...structuredClone(first), id, origin: 'birth', generation: id - 2,
      parents: [id === 3 ? 1 : id - 1, 2], bornTick, ageTicks: world.tick - bornTick });
  }
  Object.assign(world.population, { nextId: 6, arrivals: 1, births: 3 });
  first.ageTicks = first.lifespan - 1;
  const { x, y } = first.character;
  for (const actor of world.characters) {
    if (actor.id === 2) continue;
    const p = actor.personality;
    const parentId = actor.parents[0];
    p.habitMoments = {};
    if (parentId) p.familyHabits = {};
    for (const kind of ['bow', 'fruit']) {
      const count = baseHabitStyle(world, actor, kind).threshold;
      const waiting = actor.id === 5 && kind === 'fruit';
      const learnedTick = actor.bornTick + 200 * actor.id;
      const lights = Array(count).fill(80);
      lights[count - 1] = 50;
      p.practice[kind] = waiting ? count - 1 : count;
      p.habitMoments[kind] = waiting ? { lights: lights.slice(1) } : { lights, learnedTick, x, y,
        weather: actor.id === 4 ? 'rain' : 'sunny' };
      if (kind === 'bow') p.habitMoments[kind].color = actor.id === 4 ? '#9ddfff' : '#ffb661';
      if (parentId) p.familyHabits[kind] = { parentId, double: false, x, y, seenTick: learnedTick - 1,
        ...(waiting ? {} : { learnedTick }) };
    }
  }
  const tree = world.trees[0];
  Object.assign(world.characters.at(-1).character, { action: 'eat', intent: 'carry', carrying: 'fruit',
    target: { x, y }, carryingFrom: { x: tree.x, y: tree.y }, fruitHeritage: { ...tree.heritage } });
  stepWorld(world, 2);
  const result = validateWorld(world);
  assert(result.ok, result.error);
  return world;
}

export async function habitRelayCase(isolatedPage, screenshot, width) {
  const { context, page } = await isolatedPage({ width, height: 800 }, { world: family() });
  try {
    const sheet = page.locator('#sheet-content');
    const relay = sheet.locator('.habit-relay');
    const portraits = relay.locator('.relay-pictures button');
    const ids = () => portraits.locator('strong').allTextContents();
    await page.locator('#companions').click();
    await sheet.locator('[data-actor="5"]').click();
    await sheet.getByRole('button', { name: '家系図', exact: true }).click();
    assert.deepEqual(await ids(), ['3号', '4号', '5号']);
    assert.equal(await relay.locator('[data-kind="fruit"]').count(), 0);
    await page.clock.runFor(TICK_MS);
    const fruit = relay.locator('[data-kind="fruit"]');
    await fruit.click();
    assert.equal(await fruit.getAttribute('aria-pressed'), 'true');
    await relay.locator('[data-kind="bow"]').click();
    assert(await relay.locator('[aria-pressed=true]').evaluate(tab => {
      const style = getComputedStyle(tab);
      const luminance = rgb => {
        const [r, g, b] = rgb.match(/\d+/g).map(n => n / 255)
          .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fg = luminance(style.color), bg = luminance(style.backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5;
    }), 'クリック後も選択中の文字と背景を区別できる');
    assert.equal(await relay.locator('canvas').count(), 3);
    const animated = () => relay.locator('canvas').first().evaluate(c => c.getAnimations().length > 0);
    assert(await animated());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await animated(), false);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
    await relay.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await screenshot(page, 'habit-relay-' + width);
    await relay.getByRole('button', { name: /前へ/ }).click();
    assert.deepEqual(await ids(), ['1号', '3号', '4号']);
    const original = await portraits.first().locator('canvas').evaluate(c => c.toDataURL());
    await portraits.first().click();
    assert.match(await sheet.locator('.kin-tree article').textContent(), /ぴかりん1号.*光に還った/);
    const own = sheet.locator('.habit-moment[data-habit="bow"] canvas');
    assert(await own.evaluate(c => c.toDataURL()) === original, '光に還った親が覚えた日の絵を再現');
    return { first: await ids() };
  } finally { await context.close(); }
}
