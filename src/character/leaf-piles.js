import { dayInfo } from '../simulation/time.js';
import { distance, findPath, isWalkable, tileAt } from '../simulation/spatial.js';

export const LEAF_BUNDLE = 0.16;

export function leafGatheringReady(world) {
  const c = world.character;
  return world.simulationVersion >= 17 && world.simulationVersion < 39 && world.weather !== 'rain' && dayInfo(world).phase !== '夜'
    && c.carrying === null && c.hunger < 38 && c.energy >= 70 && c.light >= 50;
}

export function canHeapAt(world, point) {
  if (world.simulationVersion >= 39) return false;
  if (!point || !isWalkable(world, point.x, point.y)) return false;
  const tile = tileAt(world, point.x, point.y);
  return tile.puddle <= 0.15 && tile.litter <= 1 - LEAF_BUNDLE
    && distance(point, world.nest) !== 0
    && !world.trees.some(tree => distance(point, tree) === 0)
    && !world.bushes.some(bush => distance(point, bush) === 0)
    && !world.flowers.some(flower => distance(point, flower) === 0);
}

// 葉を増やさず、多い側へ集める。採取前の量で比べ、直後の逆送を防ぐ。
export function leafPileDestination(world, source) {
  if (world.simulationVersion >= 39) return null;
  if (!source || !isWalkable(world, source.x, source.y)) return null;
  const from = tileAt(world, source.x, source.y);
  if (from.litter < LEAF_BUNDLE || from.puddle > 0.15) return null;
  const candidates = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (dx === 0 && dy === 0) continue;
    if (Math.abs(dx) + Math.abs(dy) > 2) continue;
    const point = { x: source.x + dx, y: source.y + dy };
    if (!canHeapAt(world, point)) continue;
    const tile = tileAt(world, point.x, point.y);
    if (tile.litter < from.litter) continue;
    candidates.push({ ...point, score: tile.litter - tile.shade * 0.15 - distance(source, point) * 0.1 });
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  for (const point of candidates) {
    const path = findPath(world, source, point);
    if (path?.length && path.length <= 2 && path.every(p => tileAt(world, p.x, p.y).puddle <= 0.15)) {
      return { x: point.x, y: point.y, path };
    }
  }
  return null;
}

export function leafGatheringCandidate(world) {
  if (!leafGatheringReady(world)) return null;
  const c = world.character, sources = [];
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    if (Math.abs(dx) + Math.abs(dy) > 4) continue;
    const point = { x: c.x + dx, y: c.y + dy };
    if (!isWalkable(world, point.x, point.y)) continue;
    const tile = tileAt(world, point.x, point.y);
    if (world.simulationVersion >= 32 && distance(c, point) > 0 && tile.litter - 0.02 < LEAF_BUNDLE) continue;
    if (tile.litter >= LEAF_BUNDLE && tile.litter <= 1 - LEAF_BUNDLE && tile.puddle <= 0.15) sources.push(point);
  }
  sources.sort((a, b) => distance(c, a) - distance(c, b) || a.y - b.y || a.x - b.x);
  for (const point of sources) {
    const path = findPath(world, c, point);
    if (!path || path.length > 4 || path.some(p => tileAt(world, p.x, p.y).puddle > 0.15)) continue;
    if (leafPileDestination(world, point)) return { ...point, path };
  }
  return null;
}
