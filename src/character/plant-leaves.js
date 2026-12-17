import { clamp } from '../core/config.js';
import { seasonInfo } from '../simulation/time.js';
import { distance, isWalkable, neighbors } from '../simulation/spatial.js';
import { materialProfile } from '../simulation/heritage.js';

export const PLANT_LEAF_BUNDLE = 0.16;
export const MIN_LEAF_VITALITY = 0.45;
const EPSILON = 1e-12;

/** 採葉後にも残す葉を除いた実量。木部と根の蓄えを材料へ換算しない。 */
export function plantLeafStock(world, source, target) {
  if (world.simulationVersion < 39 || !['tree', 'bush'].includes(source) || !target) return null;
  const plant = (source === 'tree' ? world.trees : world.bushes)
    .find(item => item.id === target.id && item.x === target.x && item.y === target.y);
  if (!plant || plant.dormant || !isWalkable(world, plant.x, plant.y) || plant.growth < 0.45
    || plant.vitality <= MIN_LEAF_VITALITY
    || (source === 'bush' && (plant.reserve <= 0.25 || plant.phase === 'dormant'))) return null;
  // 茂みの実葉量 growth * (0.12 + 0.88 * vitality) の可変部分だけを採る。
  const capacity = plant.growth * (source === 'tree' ? 2 * seasonInfo(world).foliage : 0.88);
  const available = capacity * (plant.vitality - MIN_LEAF_VITALITY);
  return capacity > 0 && available + EPSILON >= PLANT_LEAF_BUNDLE ? { plant, capacity, available } : null;
}

export function canGatherPlantLeaves(world, source, target, standing) {
  return !!standing && isWalkable(world, standing.x, standing.y) && distance(target ?? standing, standing) === 1
    && plantLeafStock(world, source, target) !== null;
}

/** 近くで見える植物の四隣だけを候補とする。実経路と帰路は共通の採材計画が判定する。 */
export function plantLeafCandidates(world) {
  if (world.simulationVersion < 39) return [];
  const candidates = [];
  for (const [source, plants] of [['tree', world.trees], ['bush', world.bushes]]) {
    for (const plant of plants) {
      if (distance(world.character, plant) > 6 || !plantLeafStock(world, source, plant)) continue;
      const plantTarget = { id: plant.id, x: plant.x, y: plant.y };
      for (const standing of neighbors(world, plant.x, plant.y)) {
        if (distance(world.character, standing) > 6) continue;
        candidates.push({ ...standing, source, plantTarget });
      }
    }
  }
  return candidates;
}

/** 実作業完了時だけ有限量を一度減らす。キャンセルは植物を傷めない。 */
export function harvestPlantLeaves(world, source, target, standing) {
  if (!canGatherPlantLeaves(world, source, target, standing)) return null;
  const stock = plantLeafStock(world, source, target);
  stock.plant.vitality = clamp(stock.plant.vitality - PLANT_LEAF_BUNDLE / stock.capacity,
    MIN_LEAF_VITALITY, 1);
  return { amount: PLANT_LEAF_BUNDLE, traits: materialProfile(stock.plant.heritage) };
}

export function faceGatherTarget(character) {
  const target = character.gatherTarget;
  if (!target) return;
  character.facing = target.x > character.x ? 'right' : target.x < character.x ? 'left'
    : target.y > character.y ? 'front' : 'back';
}
