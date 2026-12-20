import assert from 'node:assert/strict';
import { TICKS_PER_DAY } from '../../src/core/config.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { savedWorld } from './saved-garden.mjs';

export async function roofFlowersCase(isolatedPage, screenshot, width) {
  const w = createWorld();
  w.tick = 10 * TICKS_PER_DAY;
  const [first] = w.characters;
  const next = { ...structuredClone(first), id: 2, origin: 'visitor', bornTick: TICKS_PER_DAY };
  w.characters.push(next);
  Object.assign(w.population, { nextId: 3, arrivals: 1 });
  Object.assign(w.nest, { leaves: 1.5, twigs: 1.2 });
  Object.assign(w.nest.furnishings, { frame: .48, roof: .48 });
  const colors = ['#ff9588', '#9ddfff'];
  for (const [i, actor] of w.characters.entries()) {
    const { x, y, id, heritage } = w.flowers[i];
    const tick = (i + 2) * TICKS_PER_DAY;
    heritage.color = colors[i];
    actor.personality.flowerVisits = [{ x, y, id, color: colors[i], firstTick: tick, lastTick: tick, visits: 1 }];
  }
  first.ageTicks = first.lifespan - 1;
  stepWorld(w);
  assert.deepEqual(validateWorld(w), { ok: true });
  const { context, page } = await isolatedPage({ width, height: 800 }, { world: w, hasTouch: width < 400 });
  try {
    const press = target => width < 400 ? target.tap() : target.click();
    const before = await savedWorld(page);
    await press(page.locator('#care'));
    await press(page.getByRole('button', { name: '寝床を見る', exact: true }));
    const roof = page.locator('.roof-flowers');
    assert.deepEqual(await roof.locator('button').allTextContents(), ['2号', '1号']);
    await roof.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const counts = await roof.locator(':scope > canvas').evaluate((canvas, colors) => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      return colors.map(hex => {
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] * 65536 + data[i + 1] * 256 + data[i + 2] === parseInt(hex.slice(1), 16)) n++;
        }
        return n;
      });
    }, [...colors, '#ffdf69']);
    assert.ok(counts.every(n => n > 0));
    assert.match(await roof.textContent(), /金の房/);
    assert.ok(await page.locator('#sheet-content').evaluate(el => el.scrollWidth <= el.clientWidth));
    await screenshot(page, 'roof-flowers-' + width);
    await press(roof.getByRole('button', { name: /1号の家系図/ }));
    assert.match(await page.locator('#sheet-content').textContent(), /光に還/);
    assert.equal(await page.locator('.flower-memory').count(), 1);
    assert.deepEqual(await savedWorld(page), before);
    // 開いたまま資材が減り、寝床ごと変わったときに旧居へ案内しない。
    const moved = await page.evaluate(async () => {
      const { createWorld } = await import('/src/simulation/world.js');
      const { actorView } = await import('/src/simulation/actors.js');
      const { home } = await import('/src/ui/gardening.js');
      const root = createWorld();
      const view = actorView(root, root.characters[0]);
      const panel = document.createElement('div');
      let destination, reopened;
      const actions = { focus: place => { destination = place; }, open: name => {
        reopened = name;
        panel.replaceChildren();
        home(view, panel, actions);
      } };
      const refresh = home(view, panel, actions);
      view.nest.leaves = 0.25;
      root.tick++;
      refresh();
      const leaves = panel.querySelector('meter').value;
      view.nest = { ...view.nest, x: view.nest.x + 1 };
      root.tick++;
      refresh();
      panel.querySelector('button').click();
      return { leaves, reopened, current: destination === view.nest };
    });
    assert.deepEqual(moved, { leaves: 0.25, reopened: 'home', current: true });
    return { counts };
  } finally { await context.close(); }
}
