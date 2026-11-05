import { clamp, ENVIRONMENT_INTERVAL, MAX_ABANDONED_NESTS, NEST_MATERIAL_CAPACITY,
  FOOTSTEP_WEAR, FOOTSTEP_GRASS_LOSS } from '../core/config.js';
import { distance, tileAt, isWalkable } from './spatial.js';
import { recordEvent } from './events.js';

// 旧保存の検査・初期化では、その版の材料上限を使う。
export const nestMaterialCapacity = world => world.simulationVersion >= 19 ? NEST_MATERIAL_CAPACITY : 1;

// 過去の濡れや移転は推測しない。新規生成と検証済み旧版の移行時だけ呼ぶ。
export function initializeHomes(world) {
  world.nest.dampExposure ??= 0;
  world.abandonedNests ??= [];
  world.stats.nestMoves ??= 0;
  return world;
}

export function updateNestComfort(world) {
  const wet = tileAt(world, world.nest.x, world.nest.y).puddle;
  world.nest.comfort = clamp(world.nest.leaves * 0.65 + world.nest.twigs * 0.35) * (1 - wet * 0.5);
}

export const homeObservationRadius = world => world.config.personality === 'curious' ? 7 : 6;

export function updateHomeExperience(world) {
  if (!Number.isFinite(world.nest.dampExposure) || world.tick % ENVIRONMENT_INTERVAL !== 0
    || distance(world.character, world.nest) > 2) return;
  const wet = tileAt(world, world.nest.x, world.nest.y).puddle;
  world.nest.dampExposure = clamp(world.nest.dampExposure + (wet - world.nest.dampExposure) * 0.015);
}

export function canRelocateTo(world, point) {
  if (!point || !(world.nest.dampExposure >= 0.55) || !isWalkable(world, point.x, point.y)
    || distance(point, world.nest) < 4) return false;
  const tile = tileAt(world, point.x, point.y);
  if (tile.puddle > 0.22 || world.nest.dampExposure - tile.puddle < 0.35
    || tile.grass <= 0.15 || tile.wear >= 0.55) return false;
  return ![...world.trees, ...world.flowers, ...world.bushes].some(plant => distance(plant, point) === 0);
}

export function relocationCandidates(world) {
  if (!(world.nest.dampExposure >= 0.55) || world.character.carrying !== null) return [];
  const c = world.character, radius = homeObservationRadius(world), candidates = [];
  const food = c.memory.filter(memory => memory.fruit >= 1);
  for (let dy = -radius; dy <= radius; dy += 1) for (let dx = -radius; dx <= radius; dx += 1) {
    if (Math.abs(dx) + Math.abs(dy) > radius) continue;
    const point = { x: c.x + dx, y: c.y + dy };
    if (!canRelocateTo(world, point)) continue;
    const tile = tileAt(world, point.x, point.y);
    // 到着時の自分の一歩だけで候補が不適格になる行き来を避ける。
    if (distance(c, point) > 0 && (tile.grass - FOOTSTEP_GRASS_LOSS <= 0.15
      || tile.wear + FOOTSTEP_WEAR >= 0.55)) continue;
    const foodDistance = Math.min(12, ...food.map(memory => distance(point, memory)));
    candidates.push({ ...point, score: -tile.puddle * 3 + tile.grass * 0.15
      - distance(c, point) * 0.045 - foodDistance * 0.012 });
  }
  return candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
}

// 居住跡を整理する時も、残材はその場所だけへ戻す。満杯分は土へ還元する。
function returnRemains(world, nest) {
  const tile = tileAt(world, nest.x, nest.y);
  for (const [source, field] of [['leaves', 'litter'], ['twigs', 'twigs']]) {
    const total = tile[field] + nest[source];
    const surplus = Math.max(0, total - 1);
    tile[field] = clamp(total);
    tile.fertility = clamp(tile.fertility + surplus * 0.06);
  }
}

export function completeRelocation(world) {
  const c = world.character;
  if (c.intent !== 'relocate' || !c.target || c.path.length || c.carrying !== null
    || distance(c, c.target) !== 0 || !canRelocateTo(world, c.target)) return false;
  const previous = world.nest;
  const reusable = world.abandonedNests.find(nest => distance(nest, c.target) === 0);
  // 再利用する跡を先に外す。同じ材料を新居と旧居へ二重に残さない。
  world.abandonedNests = world.abandonedNests.filter(nest => nest !== reusable);
  if (previous.leaves > 0 || previous.twigs > 0) {
    world.abandonedNests.push({ x: previous.x, y: previous.y, leaves: previous.leaves, twigs: previous.twigs });
  }
  while (world.abandonedNests.length > MAX_ABANDONED_NESTS) returnRemains(world, world.abandonedNests.shift());
  world.nest = { x: c.x, y: c.y, leaves: reusable?.leaves ?? 0, twigs: reusable?.twigs ?? 0,
    repairs: 0, comfort: 0, dampExposure: 0 };
  updateNestComfort(world);
  world.stats.nestMoves += 1;
  recordEvent(world, 'nest-move', `寝床を（${previous.x + 1}, ${previous.y + 1}）から（${c.x + 1}, ${c.y + 1}）へ移した。`);
  return true;
}

export function updateAbandonedNests(world) {
  if (!Array.isArray(world.abandonedNests)) return;
  const rain = world.weather === 'rain';
  const capacity = nestMaterialCapacity(world);
  for (const nest of world.abandonedNests) {
    const leafLoss = Math.min(nest.leaves, rain ? 0.00055 : 0.00016);
    const twigLoss = Math.min(nest.twigs, rain ? 0.00015 : 0.00005);
    nest.leaves = clamp(nest.leaves - leafLoss, 0, capacity);
    nest.twigs = clamp(nest.twigs - twigLoss, 0, capacity);
    const tile = tileAt(world, nest.x, nest.y);
    tile.fertility = clamp(tile.fertility + (leafLoss + twigLoss) * 0.06);
  }
  world.abandonedNests = world.abandonedNests.filter(nest => nest.leaves > 0 || nest.twigs > 0);
}
