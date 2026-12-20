import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createGroup } from '../../src/simulation/groups.js';
import { createWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

// 同じ色が一巡する番号の群れを両端にも置き、背丈・頬・花の記録を見分けられる試料にする。
function threeGroups() {
  const w = createWorld();
  w.tick = 6 * TICKS_PER_DAY;
  const template = structuredClone(w.characters[0]);
  for (const [id, x, y] of [[6, 0, 0], [11, w.width - 1, w.height - 1]]) {
    w.groups.push(createGroup(id));
    w.nests.push({ ...structuredClone(w.nest), id, x, y });
  }
  Object.assign(w.population, { nextGroupId: 12, nextId: 11, births: 8, arrivals: 1 });
  for (let id = 2; id <= 10; id++) {
    const actor = structuredClone(template);
    const parents = id === 2 ? [] : id <= 6 ? [1, 2] : [4, 5];
    const groupId = id < 4 ? 1 : id < 8 ? 6 : 11;
    Object.assign(actor, { id, groupId, parents, origin: parents.length ? 'birth' : 'visitor',
      generation: id === 2 ? 0 : id <= 6 ? 1 : 2, ageTicks: id === 7 ? 0 : 2 * TICKS_PER_DAY });
    if (id === 4) actor.ageTicks = actor.lifespan - 1;
    if (groupId === 6) Object.assign(actor.traits, { hue: .25, appearance: { cheek: 'honey', size: 'small' } });
    if (groupId === 11) Object.assign(actor.traits, { hue: .75, appearance: { cheek: 'peach', size: 'large' } });
    Object.assign(actor.traits, { activity: id / 10, sociality: 1 - id / 10, independence: id % 2 ? .8 : .4 });
    const x = groupId === 6 ? (id - 4) * 5 : groupId === 11 ? w.width - 1 - (id - 8) * 5 : 12 + (id - 2) * 7;
    const y = groupId === 6 ? 0 : groupId === 11 ? w.height - 1 : 15;
    Object.assign(actor.character, { x, y, previousX: x, previousY: y });
    if (id % 2 === 0) {
      const flower = w.flowers[id % 3];
      actor.personality.flowerVisits = [{ x: flower.x, y: flower.y, id: flower.id,
        color: flower.heritage.color, firstTick: w.tick, lastTick: w.tick, visits: 1 }];
    }
    w.characters.push(actor);
  }
  assert.deepEqual(validateWorld(w), { ok: true });
  return w;
}

export async function groupMapCase(isolatedPage, screenshot, width) {
  const world = threeGroups();
  const { context, page } = await isolatedPage({ width, height: 800 }, { world, hasTouch: width < 400 });
  try {
    const press = selector => width < 400 ? page.locator(selector).tap() : page.locator(selector).click();
    const marks = selector => page.locator(selector + ' .group-mark').evaluateAll(list => list.map(c => c.toDataURL()));
    const before = await savedWorld(page);
    await press('#companions');
    const rows = page.locator('.group-comparison .group-row');
    assert.deepEqual(await rows.locator('strong').allTextContents(), ['群れ 1 · 3匹', '群れ 6 · 4匹', '群れ 11 · 3匹']);
    assert.deepEqual(await rows.locator('small').allTextContents(), ['第1〜2世代', '第2〜3世代', '第3世代']);
    assert.deepEqual(await rows.nth(1).locator('.group-traits span').allTextContents(),
      ['活動性55%', '社交性45%', '独立心60%']);
    const icons = await marks('.group-comparison');
    assert.equal(new Set(icons).size, 3);
    assert.equal(await rows.locator('.group-picture canvas[data-color]:visible').count(), 5);
    assert.match(await rows.nth(2).locator('.group-picture').first().getAttribute('aria-label'), /淡いクリーム色、桃色の頬、大柄/);
    const fits = await page.locator('#sheet-content').evaluate(el => el.scrollWidth <= el.clientWidth);
    assert(fits, '比較欄は画面内に収まる');
    await screenshot(page, 'groups-' + width);
    await press('.group-comparison .group-row:last-child');
    assert.match(await page.locator(':focus').textContent(), /群れ 11/);
    await press('[data-actor="8"]');
    assert.match(await page.locator('#current-action').textContent(), /8号/);
    await press('#close-sheet');
    await press('#overview');
    await press('[data-layer="groups"]');
    await page.clock.runFor(32);
    assert.deepEqual(await marks('#group-key'), icons);
    assert.equal(await page.locator('#group-key .member-portrait').count(), 10);
    const key = await page.locator('#group-key').boundingBox();
    const map = await page.locator('#garden').boundingBox();
    assert(key.x + key.width <= map.x || key.y + key.height <= map.y, '地図端で凡例と仲間が重ならない');
    await screenshot(page, 'groups-overview-' + width);
    const overlay = () => page.locator('#garden-overlay').evaluate(el => el.toDataURL());
    const original = await overlay();
    await page.keyboard.press('h');
    assert(await page.locator('#group-key').isHidden());
    assert.notEqual(await overlay(), original);
    await page.keyboard.press('h');
    assert.equal(await overlay(), original);
    assert.deepEqual(await savedWorld(page), before);
    // 地図を開いたまま4号が光に還る。凡例も比較欄の平均も今いる子だけを使う。
    await page.clock.runFor(320);
    assert.equal(await page.locator('#group-key .group-row strong').nth(1).textContent(), '群れ 6 · 3匹');
    if (width === 375) {
      await page.setViewportSize({ width: 667, height: 375 });
      await page.clock.runFor(64);
      const horizontal = await page.locator('#garden').boundingBox();
      const compact = await page.locator('#group-key').boundingBox();
      assert(horizontal.height > 150 && compact.x + compact.width <= horizontal.x);
      await screenshot(page, 'groups-overview-landscape');
    }
    await press('#companions');
    assert.deepEqual(await rows.nth(1).locator('.group-traits span').allTextContents(),
      ['活動性60%', '社交性40%', '独立心67%']);
  } finally { await context.close(); }
}
