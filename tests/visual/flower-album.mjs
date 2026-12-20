import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

// 三人が別の日に見た同じ株。1号が光に還り、その跡に別の株が育ったところから再開。
function family() {
  const world = createWorld();
  world.tick = 10 * DAY;
  const [first] = world.characters;
  const second = { ...structuredClone(first), id: 2, origin: 'visitor', bornTick: DAY };
  const child = { ...structuredClone(first), id: 3, origin: 'birth', parents: [1, 2], generation: 1,
    bornTick: 5 * DAY, ageTicks: 5 * DAY };
  world.characters.push(second, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  const [plant] = world.flowers;
  const { id, x, y, heritage: { color } } = plant;
  for (const [actor, firstTick, lastTick] of [[first, 100, 7 * DAY], [second, 3 * DAY, 3 * DAY],
    [child, 5 * DAY + 1200, 8 * DAY + 1500]]) {
    actor.personality.flowerVisits = [{ id, x, y, color, firstTick, lastTick, visits: firstTick === lastTick ? 1 : 2 }];
  }
  plant.id = world.nextFlowerId++;
  first.ageTicks = first.lifespan - 1;
  stepWorld(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

export async function flowerAlbumCase(isolatedPage, screenshot, width) {
  const compact = width < 384;
  const world = family();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const sheet = page.locator('#sheet-content');
    const album = sheet.locator('.flower-album');
    const choose = name => press(album.getByRole('button', { name }));
    const images = () => album.locator('canvas').evaluateAll(nodes => nodes.map(canvas => canvas.toDataURL()));
    const fit = async () => assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
    const before = await savedWorld(page);
    await press(page.locator('#companions'));
    await press(sheet.locator('[data-actor="3"]'));
    await press(sheet.getByRole('button', { name: '家系図', exact: true }));
    assert.match(await sheet.locator('.flower-memory').textContent(), /今は別の株/);
    assert.match(await album.textContent(), /3号 · 2回春 6日目の夕方.*1号 · 2回春 1日目の朝/);
    await fit();
    await album.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await screenshot(page, 'flower-album-first-' + width);
    const first = await images();
    assert.equal(first.length, 2);
    await choose('最後の記録');
    const last = await images();
    assert(last.every((picture, i) => picture !== first[i]));
    assert.match(await album.textContent(), /夏 9日目の夜.*夏 8日目の朝/);
    await screenshot(page, 'flower-album-last-' + width);
    await choose(/次へ/);
    assert.match(await album.textContent(), /2号 · 1回.*2号の家系図（親）/);
    await choose(/前へ/);
    assert.deepEqual(await images(), last);
    await choose('最初の記録');
    assert.deepEqual(await images(), first);
    await choose(/1号の家系図/);
    assert.match(await sheet.locator('.kin-tree article').textContent(), /ぴかりん1号.*光に還った/);
    await choose(/次へ/);
    assert.match(await album.textContent(), /3号の家系図（子）/);
    await fit();
    assert.deepEqual(await savedWorld(page), before);
    const updates = await page.evaluate(async w => {
      const { showFlowerAlbum } = await import('/src/ui/flower-album.js');
      const [parent, child] = w.characters;
      const holder = document.createElement('article');
      const initial = JSON.stringify(w);
      const refresh = showFlowerAlbum(w, holder, child, {});
      const album = holder.querySelector('.flower-album');
      const press = label => [...album.querySelectorAll('button')].find(b => b.textContent.includes(label)).click();
      press('最後の記録');
      press('次へ');
      const unchanged = JSON.stringify(w) === initial;
      const [old] = parent.personality.flowerVisits;
      parent.personality.flowerVisits = [{ ...old, lastTick: w.tick, visits: 2 }];
      refresh();
      const selected = album.querySelector('.flower-pair > div:last-child').textContent;
      const [newPlant] = w.flowers;
      child.personality.flowerVisits = [{ ...old, id: newPlant.id, firstTick: w.tick, lastTick: w.tick }];
      refresh();
      return { unchanged, selected, hidden: album.hidden, flower: holder.querySelector('.flower-memory').dataset.flower };
    }, world);
    assert(updates.unchanged && updates.hidden);
    assert.match(updates.selected, /2号 · 2回夏 11日目の朝/);
    assert.equal(updates.flower, String(world.flowers[0].id));
    return { width, visitors: 2, snapshots: first.length + last.length };
  } finally { await context.close(); }
}
