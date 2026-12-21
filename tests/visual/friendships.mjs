import assert from 'node:assert/strict';
import { validateWorld } from '../../src/persistence/storage.js';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld } from './saved-garden.mjs';

export async function friendshipsCase(isolatedPage, screenshot, width) {
  const { world } = storyGarden();
  const visitor = world.characters[1].character;
  visitor.x = visitor.previousX = world.character.x + 6;
  // 次の記録で1号の仲良しが2号から3号に替わり、花飾りの一輪目が開く。
  world.friends.links.push({ a: 1, b: 2, times: 14, seen: world.tick },
    { a: 1, b: 3, times: 14, seen: world.tick - 20 });
  world.tick += 19;
  assert.deepEqual(validateWorld(world), { ok: true });
  const compact = width < 400;
  const { context, page } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    const card = page.locator('.friendship');
    const picture = card.locator('canvas');
    const pixels = () => picture.evaluate(el => el.toDataURL());
    const before = await savedWorld(page);
    await press('#companions');
    assert.equal(await card.locator('h3').textContent(), '1号と2号');
    assert.match(await card.textContent(), /おたがいに仲良し.*約2時間48分/);
    const original = await pixels();
    await press('.friend-next');
    assert.equal(await card.locator('h3').textContent(), '1号と3号');
    assert.match(await card.textContent(), /3号の仲良しは1号/);
    await press('.friend-prev');
    assert.equal(await pixels(), original);
    await press('#close-sheet');
    await press('#companions');
    assert.deepEqual(await savedWorld(page), before);
    await page.clock.runFor(320);
    assert.equal(await card.locator('h3').textContent(), '1号と3号');
    assert.equal(await picture.getAttribute('aria-label'), 'ふたりの花飾り　1輪');
    assert.notEqual(await pixels(), original);
    assert.equal(await page.locator('[data-actor="1"] .friend-label').textContent(), '仲良し 3号');
    assert(await page.locator('#sheet-content').evaluate(el => el.scrollWidth <= el.clientWidth));
    await screenshot(page, 'friendships-' + width);
    await press('.friend-visit');
    assert.equal(await page.locator('#sheet-title').textContent(), 'ぴかりん3号');
    assert.match(await page.locator('#current-action').textContent(), /3号/);
  } finally { await context.close(); }
}

export async function garlandCase(isolatedPage, screenshot, width) {
  const { world } = storyGarden();
  world.tick += 60;
  world.friends.links.push({ a: 1, b: 2, times: 120, seen: world.tick });
  assert.deepEqual(validateWorld(world), { ok: true });
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    await page.locator('#pause').click();
    const action = await page.locator('#current-action').textContent();
    const card = page.locator('.story-picture');
    assert.ok(await card.isHidden());
    await page.locator('#settings').click();
    await page.getByRole('button', { name: '自動観察', exact: true }).click();
    await page.clock.runFor(48);
    assert.ok(await card.isVisible());
    assert.match(await card.textContent(), /1号と2号.*8輪目/);
    assert.equal(await page.locator('#current-action').textContent(), action);
    const box = await card.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 800);
    await screenshot(page, 'garland-' + width);
    await page.keyboard.press('Escape');
    assert.ok(await card.isHidden());
    assert.deepEqual(await savedWorld(page), world);
  } finally { await context.close(); }
}
