import { surfaceWater } from './hydrology.js';
import { distance, fixtureAt, tileAt } from './spatial.js';

export const CAMPFIRE_TICKS = 160;

export function isFireSeat(fire, point) {
  return distance(fire, point) === 2 && (point.x === fire.x || point.y === fire.y);
}

export function isWarming(world, character) {
  return !!world.campfire && character.action === 'warmByFire' && isFireSeat(world.campfire, character);
}

function dryLand(tile) {
  return tile?.terrain === 'land' && surfaceWater(tile) <= 0.1;
}

export function clearGround(world, point) {
  return dryLand(tileAt(world, point.x, point.y))
    && !fixtureAt(world, point) && !world.foodCaches.some(p => !distance(p, point))
    && !world.trees.some(p => !distance(p, point)) && !world.bushes.some(p => !distance(p, point))
    && !world.flowers.some(p => !distance(p, point)) && !world.nests.some(p => !distance(p, point));
}

export function fireSiteAvailable(world, { x, y }) {
  const tile = tileAt(world, x, y);
  if (!dryLand(tile) || tile.shore) return false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const ground = tileAt(world, x + dx, y + dy);
    if (!ground || ground.plume) return false;
  }
  // 歩数では斜め隣の木を遠く見積もる。石の輪の半径1マスに、枝葉の広がりを加える。
  const apart = (p, radius) => (p.x - x) ** 2 + (p.y - y) ** 2 >= radius ** 2;
  const clearOf = (items, radius) => items.every(p => apart(p, radius));
  return world.trees.every(tree => apart(tree, 1 + 3 * (1 + (tree.giant ?? 0))))
    && clearOf(world.nests, 4) && clearOf(world.abandonedNests, 4) && clearOf(world.settlements, 4)
    && clearOf(world.bushes, 2.5) && clearOf(world.deadwood, 2.5)
    && clearOf(world.flowers, 2) && clearOf(world.foodCaches, 2);
}

// 環境更新の直後に一度だけ消火を判定し、全員が同じ残り時間を参照する。
export function updateCampfire(world) {
  const fire = world.campfire;
  if (fire && (world.weather === 'rain' || world.tick - fire.litTick >= CAMPFIRE_TICKS
    || !fireSiteAvailable(world, fire))) world.campfire = null;
}
