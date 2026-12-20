import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { savedWorld } from './saved-garden.mjs';

export async function treeFamilyCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const [parent, tree, first, second] = world.trees;
  tree.parents = [parent.id];
  tree.heritage.generation = 1;
  for (const child of [first, second]) {
    child.parents = [tree.id];
    child.heritage.generation = 2;
  }
  assert.deepEqual(validateWorld(world), { ok: true });
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = locator => compact ? locator.tap() : locator.click();
    await press(page.locator('#overview'));
    const { offsetX, offsetY, pixelWidth, pixelHeight, tile } = gardenSceneLayout(world, { compact });
    const bounds = await page.locator('#garden').boundingBox();
    const x = bounds.x + (offsetX + (tree.x + 0.5) * tile) * bounds.width / pixelWidth;
    const y = bounds.y + (offsetY + (tree.y + 0.5) * tile) * bounds.height / pixelHeight;
    if (compact) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    const panel = page.locator('#sheet-content .tree-family');
    const visit = name => press(panel.getByRole('button', { name }));
    await panel.waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await panel.locator('canvas').count(), 3);
    assert(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
    assert.match(await panel.innerText(), /親の木 0\s*この木 1\s*子の木 2/);
    await screenshot(page, 'tree-family-' + width);
    await visit('次の子へ');
    await visit('子の木 3');
    assert.match(await panel.innerText(), /この木 3/);
    await visit('親の木 1');
    await visit('親の木 0');
    assert.match(await panel.innerText(), /この木 0/);

    const result = await page.evaluate(async w => {
      const { showTreeFamily } = await import('/src/ui/tree-family.js');
      const holder = document.createElement('div');
      const [parent, tree] = w.trees;
      const draw = showTreeFamily(w, holder, tree, () => { throw Error('消えた木へ移動した'); });
      holder.querySelector('.album-heading button').click();
      w.trees = w.trees.filter(t => t.id !== 3);
      draw();
      const fallback = holder.textContent.includes('子の木 2') && holder.querySelector('.album-heading button').hidden;
      const stale = holder.querySelector('.tree-portraits button');
      // 同じ場所に別の木が生えても親とは見なさない。
      w.trees[0] = { ...parent, id: w.trees.length };
      stale.click();
      const detached = !holder.textContent.includes('親の木');
      w.trees = [w.trees[0], tree];
      draw();
      return { fallback, detached, hidden: holder.firstChild.hidden };
    }, world);
    assert.deepEqual(result, { fallback: true, detached: true, hidden: true });
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(await savedWorld(page, { away: true }), world);
    return result;
  } finally { await context.close(); }
}
