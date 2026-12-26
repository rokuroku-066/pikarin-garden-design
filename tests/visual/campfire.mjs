import assert from 'node:assert/strict';
import { storyGarden } from '../support/story-garden.js';
import { savedWorld } from './saved-garden.mjs';

// 火の両脇と奥に座った子を立体と平面で見比べる。
export function campfireGarden() {
  const { world } = storyGarden();
  world.tick += 1380;
  world.lastCampfireTick = world.tick - 60;
  world.campfire = { x: 19, y: 14, litTick: world.lastCampfireTick };
  const seats = [[17, 14, 'right'], [21, 14, 'left'], [19, 12, 'front']];
  for (const [i, actor] of world.characters.entries()) {
    const [x, y, facing] = seats[i];
    Object.assign(actor.character, { x, y, previousX: x, previousY: y, facing, target: { x, y },
      action: 'warmByFire', intent: 'warmByFire', actionTicks: 32, lastDecisionTick: world.tick - 32 });
  }
  return world;
}

export async function checkCampfireView(page, screenshot, world) {
  await page.locator('#watch').evaluate(element => element.click());
  await page.clock.runFor(32);
  const caption = page.locator('#observation-panel');
  assert.match(await caption.textContent(), /3匹で焚火/);
  assert.ok(await caption.isVisible());
  await screenshot('campfire');
  assert.deepEqual(await savedWorld(page), world);
}

export async function campfireCase(isolatedPage, screenshot, width) {
  const world = campfireGarden();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world });
  try {
    await checkCampfireView(page, name => screenshot(page, name + '-' + width), world);
  } finally { await context.close(); }
}
