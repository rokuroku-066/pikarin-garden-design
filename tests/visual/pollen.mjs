import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

export async function pollenCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const [plant, source] = world.flowers.filter(f => f.phase === 'bloom');
  plant.pollen = { id: source.id, heritage: { ...source.heritage } };
  const compact = width < 384;
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, hasTouch: compact });
  try {
    const press = selector => compact ? page.locator(selector).tap() : page.locator(selector).click();
    await press('#overview');
    await press('[data-layer="flowers"]');
    await press('#flower-visit');
    const pair = page.locator('#sheet-content .pollen');
    assert.match(await pair.textContent(), /蝶が届けた花粉/);
    assert.equal(await pair.locator('canvas').count(), 2);
    assert(await pair.evaluate(node => node.scrollWidth <= node.clientWidth));
    await screenshot(page, 'pollen-' + width);
    await press('.pollen button');
    assert((await page.locator('#sheet-content').innerText()).includes('株 ' + source.id));
    const result = await page.evaluate(async w => {
      const { showPollen } = await import('/src/ui/pollen.js');
      const pair = document.createElement('article');
      const plant = w.flowers.find(f => f.pollen);
      const render = showPollen(w, pair, plant, () => { throw Error('移動先がない'); });
      const stale = pair.querySelector('button');
      w.flowers = w.flowers.filter(f => f.id !== plant.pollen.id);
      stale.click();
      const unlinked = !pair.querySelector('button') && pair.querySelectorAll('canvas').length === 2;
      plant.pollen = { ...plant.pollen, manual: true, heritage: {} };
      render();
      const hand = pair.textContent.includes('手でつけた花粉') && pair.querySelectorAll('canvas').length === 1;
      delete plant.pollen;
      render();
      return { unlinked, hand, released: pair.firstChild.hidden };
    }, world);
    assert.deepEqual(result, { unlinked: true, hand: true, released: true });
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(await savedWorld(page, { away: true }), world);
    return result;
  } finally { await context.close(); }
}
