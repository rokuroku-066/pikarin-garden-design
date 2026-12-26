import { surfaceWater } from './hydrology.js';
import { distance, fixtureAt, tileAt } from './spatial.js';

export const CAMPFIRE_TICKS = 160;

export function isFireSeat(fire, point) {
  return distance(fire, point) === 2 && (point.x === fire.x || point.y === fire.y);
}

export function isWarming(world, character) {
  return !!world.campfire && character.action === 'warmByFire' && isFireSeat(world.campfire, character);
}

export function clearGround(world, point) {
  const tile = tileAt(world, point.x, point.y);
  return tile?.terrain === 'land' && surfaceWater(tile) <= 0.1
    && !fixtureAt(world, point) && !world.foodCaches.some(p => !distance(p, point))
    && !world.trees.some(p => !distance(p, point)) && !world.bushes.some(p => !distance(p, point))
    && !world.flowers.some(p => !distance(p, point)) && !world.nests.some(p => !distance(p, point));
}

export function fireSiteAvailable(world, point) {
  return clearGround(world, point) && !tileAt(world, point.x, point.y).shore
    && !world.nests.some(p => distance(p, point) <= 2)
    && !world.settlements.some(p => distance(p, point) <= 2)
    && !world.trees.some(p => distance(p, point) <= 1);
}

// 環境更新の直後に一度だけ消火を判定し、全員が同じ残り時間を参照する。
export function updateCampfire(world) {
  const fire = world.campfire;
  if (fire && (world.weather === 'rain' || world.tick - fire.litTick >= CAMPFIRE_TICKS
    || !fireSiteAvailable(world, fire))) world.campfire = null;
}
