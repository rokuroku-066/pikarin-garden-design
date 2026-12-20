import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

function family() {
  const world = createWorld();
  world.tick = 8 * DAY;
  world.progress.tutorial = 'done';
  const [first] = world.characters;
  const visitor = { ...structuredClone(first), id: 2, origin: 'visitor', bornTick: DAY };
  const child = { ...structuredClone(first), id: 3, origin: 'birth', parents: [1, 2], generation: 1,
    bornTick: 5 * DAY, ageTicks: 3 * DAY };
  child.traits.appearance = { size: 'large', cheek: 'peach' };
  child.treasures.items = [
    { kind: 'stone', x: 12, y: 14, tick: 5 * DAY + 380, viewedAt: 5 * DAY + 500 },
    { kind: 'leaf', x: 11, y: 13, tick: 6 * DAY + 400, viewedAt: 7 * DAY + 600 },
    { kind: 'petal', x: world.width - 1, y: world.height - 1, tick: 5 * DAY + 4,
      viewedAt: 7 * DAY + 1500, color: '#ff9588' },
  ];
  world.characters.push(visitor, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

export async function treasureAlbumCase(isolatedPage, screenshot, width) {
  const compact = width < 400;
  const world = family();
  const { page, context } = await isolatedPage({ width, height: width === 320 ? 568 : 800 },
    { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    const sheet = page.locator('#sheet-content');
    const shelf = sheet.locator('.treasure-shelf');
    const choose = name => press(sheet.getByRole('button', { name, exact: true }));
    const before = await savedWorld(page);
    await press(page.locator('#companions'));
    await press(sheet.locator('[data-actor="3"]'));
    await choose('癖と宝物');
    const petal = shelf.getByRole('button', { name: /3号が花びらを拾った場所/ });
    const facts = () => petal.locator('canvas').evaluate(canvas => {
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
      const pixel = (r, g, b) => (v, i) => i % 4 === 0 && v === r && data[i + 1] === g && data[i + 2] === b;
      const outline = data.findIndex((r, i) => i % 4 === 0 && r < 145 && data[i + 1] < 83 && data[i + 2] < 60);
      const top = Math.floor(outline / (width * 4));
      const petals = data.filter(pixel(255, 149, 136)).length;
      return { top, petals, image: canvas.toDataURL() };
    });
    await shelf.evaluate(el => el.scrollIntoView({ block: 'center' }));
    assert.match(await petal.textContent(), /春 6日目の朝/);
    assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
    const first = await facts();
    await screenshot(page, 'treasure-found-' + width);
    await choose('最後に眺めた日');
    assert.match(await petal.textContent(), /夏 8日目の夜/);
    const last = await facts();
    await screenshot(page, 'treasure-held-' + width);
    assert(last.top >= 0 && first.top - last.top >= 18,
      '拾った時の幼体と最後に眺めた時の大柄な成体の頭の高さを比べる ' + first.top + ' → ' + last.top);
    assert(first.petals && first.petals === last.petals, '拾った花色を保つ');
    await choose('拾った日');
    assert.deepEqual(await facts(), first);
    await choose('最後に眺めた日');
    await press(petal);
    assert.match(await page.locator('#message').textContent(), /3号が花びらを拾った場所（48, 36）/);
    const visible = await page.locator('#garden-overlay').evaluate(canvas => {
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
      const i = data.findIndex((v, p) => p % 4 === 0 && v === 255 && data[p + 1] === 253 && data[p + 2] === 239);
      const rect = canvas.getBoundingClientRect();
      const x = rect.left + i / 4 % width * rect.width / width;
      const y = rect.top + Math.floor(i / 4 / width) * rect.height / height;
      return i >= 0 && x > innerWidth / 2 && y > innerHeight / 2 && x < innerWidth && y < innerHeight
        && ['#tools', '#observation-panel'].every(selector => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return x > box.right || y > box.bottom;
        });
    });
    assert(visible, '庭の右下にある選択枠を道具と字幕が隠さない');
    await screenshot(page, 'treasure-visit-' + width);
    assert.deepEqual(await savedWorld(page), before);

    const updates = await page.evaluate(async world => {
      const { actorView } = await import('/src/simulation/actors.js');
      const { showTreasureAlbum } = await import('/src/ui/treasure-album.js');
      const w = actorView(world, world.characters[2]);
      const { items } = w.treasures;
      const petal = items.pop();
      const holder = document.createElement('section');
      const refresh = showTreasureAlbum(w, holder, () => {});
      const last = holder.querySelector('.treasure-dates button:last-child');
      const label = () => holder.querySelector('.treasure-shelf > :last-child').textContent;
      last.click();
      const texts = [label()];
      const { viewedAt, ...carrying } = petal;
      w.treasures.carrying = carrying;
      refresh();
      texts.push(label());
      w.treasures.carrying = null;
      items.push(carrying);
      refresh();
      texts.push(label());
      carrying.viewedAt = viewedAt;
      const initial = JSON.stringify(world);
      refresh();
      texts.push(label());
      const image = holder.querySelector('.treasure-shelf button:last-child canvas').toDataURL();
      return { texts, image, unchanged: initial === JSON.stringify(world) };
    }, world);
    assert.deepEqual(updates.texts, ['？まだひみつ', '花びら持ち帰り中', '花びらまだ眺めていません', '花びら夏 8日目の夜']);
    assert(updates.unchanged && updates.image === last.image);
    return { width, growth: first.top - last.top, petalPixels: last.petals, visible };
  } finally { await context.close(); }
}
