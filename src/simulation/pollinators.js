import { clamp } from '../core/config.js';
import { daylight, seasonInfo } from './time.js';
import { tileAt } from './spatial.js';

export const MAX_BUTTERFLIES = 3;
export const BUTTERFLY_SPEED = 0.035;
export const POLLINATION_TICKS = 40;

/** 過去の訪花は補わず、現在の花か寝床の位置から少数の蝶を導入する。 */
export function initializePollinators(world, { overwrite = false } = {}) {
  if (overwrite || !world.butterflies) {
    const anchors = [...world.flowers].sort((a, b) => a.id - b.id);
    world.butterflies = Array.from({ length: MAX_BUTTERFLIES }, (_, id) => {
      const point = anchors[id] ?? world.nest;
      return { id, x: point.x, y: point.y, targetFlowerId: null, lastFlowerId: null, visitTicks: 0 };
    });
  }
  if (overwrite || world.stats.butterflyVisits === undefined) world.stats.butterflyVisits = 0;
  return world;
}

export function butterfliesActive(world) {
  return world.weather === 'sunny' && daylight(world) > 0.2 && seasonInfo(world).temperature > 10;
}

function visitable(world, flower) {
  const tile = tileAt(world, flower.x, flower.y);
  return flower.phase === 'bloom' && flower.vitality > 0.14 && flower.reserve > 0
    && tile?.terrain === 'land' && (tile.snow ?? 0) < 0.35;
}

/** 移動、到着後の滞在、受粉を世界tickで計算。描画頻度で位置や種数は変わらない。 */
export function updatePollinators(world) {
  if (world.simulationVersion < 40) return;
  const active = butterfliesActive(world);
  const flowers = active ? world.flowers.filter(flower => visitable(world, flower)) : [];
  const assigned = new Map();
  for (const butterfly of world.butterflies) {
    if (!active || flowers.length === 0) {
      butterfly.targetFlowerId = null;
      butterfly.visitTicks = 0;
      continue;
    }
    let target = flowers.find(flower => flower.id === butterfly.targetFlowerId);
    if (!target) {
      const score = flower => Math.hypot(flower.x - butterfly.x, flower.y - butterfly.y)
        + (flower.id === butterfly.lastFlowerId && flowers.length > 1 ? 8 : 0)
        + (assigned.get(flower.id) ?? 0) * 5 + (flower.pollination ?? 0) * 4;
      target = flowers.reduce((best, flower) => !best || score(flower) < score(best)
        || (score(flower) === score(best) && flower.id < best.id) ? flower : best, null);
      butterfly.targetFlowerId = target.id;
      butterfly.visitTicks = 0;
    }
    assigned.set(target.id, (assigned.get(target.id) ?? 0) + 1);
    const dx = target.x - butterfly.x, dy = target.y - butterfly.y;
    const range = Math.hypot(dx, dy);
    if (range > 0) {
      const amount = Math.min(BUTTERFLY_SPEED, range);
      butterfly.x = range <= BUTTERFLY_SPEED ? target.x : butterfly.x + dx / range * amount;
      butterfly.y = range <= BUTTERFLY_SPEED ? target.y : butterfly.y + dy / range * amount;
      butterfly.visitTicks = 0;
      continue;
    }
    butterfly.visitTicks += 1;
    if (butterfly.visitTicks < POLLINATION_TICKS) continue;
    target.pollination = clamp((target.pollination ?? 0) + 0.34);
    world.stats.butterflyVisits += 1;
    butterfly.lastFlowerId = target.id;
    butterfly.targetFlowerId = null;
    butterfly.visitTicks = 0;
  }
}
