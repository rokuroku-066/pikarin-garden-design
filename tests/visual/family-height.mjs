import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { savedWorld } from './saved-garden.mjs';

// 大柄の子が成体になり、両親の一人が光に還った後の庭から再開する。
function family() {
  const world = createWorld();
  const [parent] = world.characters;
  world.tick = parent.lifespan - 2 * DAY - 1;
  const visitor = { ...structuredClone(parent), id: 2, origin: 'visitor', bornTick: DAY };
  visitor.traits.appearance.size = 'small';
  const child = { ...structuredClone(parent), id: 3, origin: 'birth', parents: [1, 2], generation: 1,
    bornTick: 3 * DAY, ageTicks: world.tick - 3 * DAY };
  child.traits.appearance.size = 'large';
  world.characters.push(visitor, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  parent.ageTicks = parent.lifespan - 1;
  visitor.ageTicks = parent.ageTicks - DAY;
  stepWorld(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

export async function familyHeightCase(isolatedPage, screenshot, width) {
  const compact = width < 400;
  const world = family();
  const { page, context } = await isolatedPage({ width, height: width === 320 ? 568 : 800 },
    { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const sheet = page.locator('#sheet-content'), panel = sheet.locator('.family-height');
    const slider = panel.getByRole('slider');
    const image = () => panel.locator('canvas').evaluate(canvas => canvas.toDataURL());
    const before = await savedWorld(page);
    await press(page.locator('#companions'));
    await press(sheet.locator('[data-actor="3"]'));
    await press(sheet.getByRole('button', { name: '家系図', exact: true }));
    await panel.evaluate(el => el.scrollIntoView({ block: 'center' }));
    assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.match(await panel.textContent(), /3号 · 0日齢1号3号2号ふたりより小さい/);
    const first = await image();
    await screenshot(page, 'family-height-baby-' + width);
    await press(panel.getByRole('button', { name: '成体' }));
    assert.match(await slider.getAttribute('aria-valuetext'), /2日齢、ふたりを追いこした/);
    assert(await image() !== first);
    await screenshot(page, 'family-height-adult-' + width);
    await slider.press('ArrowLeft');
    assert.match(await slider.getAttribute('aria-valuetext'), /1.9日齢/);
    await press(panel.getByRole('button', { name: '誕生' }));
    assert(await image() === first, '誕生に戻すと同じ絵になる');
    await press(sheet.locator('[data-kin="1"]'));
    assert.equal(await panel.count(), 0);
    await press(sheet.locator('[data-kin="3"]'));
    assert(await image() === first, '親の家系図から戻っても同じ絵になる');
    assert.deepEqual(await savedWorld(page), before);

    const facts = await page.evaluate(async ({ world, day }) => {
      const { showFamilyHeight } = await import('/src/ui/family-height.js');
      const [visitor, child] = world.characters;
      const parents = [world.population.history[0], visitor];
      const holder = document.createElement('article');
      child.ageTicks = 0;
      const refresh = showFamilyHeight(world, holder, child, parents);
      const input = holder.querySelector('input');
      const controls = input.parentElement;
      const hidden = controls.hidden;
      child.ageTicks = day;
      refresh();
      const max = input.max;
      holder.querySelector('button:last-child').click();
      child.ageTicks += day / 2;
      refresh();
      const latest = input.value;
      input.value = 5;
      input.dispatchEvent(new Event('input'));
      child.ageTicks = 2 * day;
      refresh();
      const kept = input.value;
      const snapshot = JSON.stringify(world);
      const frames = new Set();
      for (let i = 0; i <= Number(input.max); i++) {
        input.value = i;
        input.dispatchEvent(new Event('input'));
        frames.add(holder.querySelector('canvas').toDataURL());
      }
      const unchanged = snapshot === JSON.stringify(world);
      const past = document.createElement('article');
      const archived = { ...child, ageTicks: day, cause: 'hunger' };
      showFamilyHeight(world, past, archived, parents);
      past.querySelector('button:last-child').click();
      const limited = past.querySelector('input').max === '10' && past.textContent.includes('1日齢');
      return { hidden, max, latest, kept, frames: frames.size, unchanged, limited };
    }, { world, day: DAY });
    assert(facts.hidden && facts.unchanged && facts.limited && facts.frames >= 19);
    assert.deepEqual([facts.max, facts.latest, facts.kept], ['10', '15', '5']);
    return { width, ...facts };
  } finally { await context.close(); }
}
