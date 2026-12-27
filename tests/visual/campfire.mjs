import assert from 'node:assert/strict';
import { clearGround, fireSiteAvailable } from '../../src/simulation/campfire.js';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld, seedGarden } from './saved-garden.mjs';

// 火の両脇と奥に座った子を見比べる。
export function campfireGarden() {
  const { world } = storyGarden();
  world.tick += 1380;
  world.lastCampfireTick = world.tick - 60;
  world.campfire = { x: 17, y: 20, litTick: world.lastCampfireTick };
  assert.ok(fireSiteAvailable(world, world.campfire));
  const seats = [[15, 20, 'right'], [19, 20, 'left'], [17, 18, 'front']];
  for (const [i, actor] of world.characters.entries()) {
    const [x, y, facing] = seats[i];
    assert.ok(clearGround(world, { x, y }));
    Object.assign(actor.character, { x, y, previousX: x, previousY: y, facing, target: { x, y },
      action: 'warmByFire', intent: 'warmByFire', actionTicks: 32, lastDecisionTick: world.tick - 32 });
  }
  return world;
}

export async function checkCampfireView(page, origin, screenshot, world) {
  await seedGarden(page, origin, world);
  await page.goto(origin);
  await page.waitForSelector('.observing #garden-depth');
  await page.locator('#watch').evaluate(element => element.click());
  await page.clock.runFor(32);
  const caption = page.locator('#observation-panel');
  const alone = world.characters.length === 1;
  assert.match(await caption.textContent(), alone ? /焚火のそばで座って/ : /3匹で焚火/);
  assert.ok(await caption.isVisible());
  await screenshot(alone ? 'campfire-evening' : 'campfire');
  assert.deepEqual(await savedWorld(page), world);
  assert.equal(await page.locator('#garden-depth').evaluate(canvas => canvas.getContext('webgl2').getError()), 0);
}
