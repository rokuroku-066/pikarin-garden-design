import { distance, findPath, isWalkable, tileAt } from '../simulation/spatial.js';
import { nestMaterialCapacity, restingPlace } from '../simulation/homes.js';
import { isClaimed } from '../simulation/actors.js';
import { leaveDeadwood } from '../simulation/deadwood.js';
import { updateShade } from '../simulation/environment.js';
import { recordEventAt } from '../simulation/events.js';
import { LEAF_BUNDLE } from './leaf-piles.js';
import { nestBuildingPlan } from './nest-work.js';
import { addGroundMaterial, materialProfile } from '../simulation/heritage.js';

export const CUT_TICKS = 48;

// 新規は木から離れた足場へ歩く。保存済みの隣接作業はそのまま続けられる。
function cuttingFootIsClear(world, tree, foot) {
  if (!tree || !foot || tree.y !== foot.y) return false;
  const dx = foot.x - tree.x, span = Math.abs(dx);
  if (span !== 1 && !(world.simulationVersion >= 24 && span === 3)) return false;
  for (let step = 1; step <= span; step++) {
    if (!isWalkable(world, tree.x + Math.sign(dx) * step, tree.y)) return false;
  }
  return true;
}

function hasRoom(world) {
  const capacity = nestMaterialCapacity(world);
  return world.nest.twigs <= capacity - LEAF_BUNDLE + Number.EPSILON * capacity;
}

function suitableTree(world, tree) {
  return tree && !tree.protected && !tree.dormant && tree.growth >= 0.45 && tree.fruit < 1
    && !world.deadwood.some(wood => wood.id === tree.id);
}

function foodRemains(world, observer = world.character, knownFrom = observer) {
  let count = 0, fruit = 0;
  for (const tree of world.trees) {
    if (tree.dormant || tree.growth < 0.8 || tree.fruit < 1 || distance(observer, tree) > 6 || distance(knownFrom, tree) > 6) continue;
    if (findPath(world, observer, tree) === null) continue;
    count += 1; fruit += Math.floor(tree.fruit);
    if (count >= 2 && fruit >= 4) return true;
  }
  return false;
}

const travelCost = (outward, homeward) => outward.length * 0.35 + homeward.length * 0.08;

function looseTwigCost(world) {
  const c = world.character;
  let best = Infinity;
  const consider = point => {
    const outward = findPath(world, c, point), homeward = nestBuildingPlan(world, point)?.path;
    if (outward !== null && homeward) best = Math.min(best, travelCost(outward, homeward));
  };
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    if (Math.abs(dx) + Math.abs(dy) > 6) continue;
    const point = { x: c.x + dx, y: c.y + dy };
    if (isWalkable(world, point.x, point.y) && tileAt(world, point.x, point.y).twigs >= LEAF_BUNDLE) consider(point);
  }
  for (const nest of world.abandonedNests) {
    if (restingPlace(world, nest)) continue;
    if (distance(c, nest) <= 6 && nest.twigs >= LEAF_BUNDLE && isWalkable(world, nest.x, nest.y)) consider(nest);
  }
  return best;
}

/** 見えている食料を残し、拾える枝より行きやすい木を実経路から選ぶ。 */
export function woodcuttingPlan(world) {
  const c = world.character;
  if (world.simulationVersion < 23 || world.tick - c.lastBuildTick < 120 || distance(c, world.nest) > 12
    || !hasRoom(world) || world.nest.twigs > world.nest.leaves || !foodRemains(world)) return null;
  const looseCost = looseTwigCost(world);
  const candidates = [];
  for (const tree of world.trees) {
    if (distance(c, tree) > 6 || !suitableTree(world, tree) || isClaimed(world, 'chop', tree)) continue;
    for (const dx of world.simulationVersion >= 24 ? [-3, 3] : [-1, 1]) {
      const target = { x: tree.x + dx, y: tree.y };
      if (!cuttingFootIsClear(world, tree, target) || !foodRemains(world, target, c)) continue;
      const path = findPath(world, c, target), homePath = nestBuildingPlan(world, target)?.path;
      if (path === null || !homePath) continue;
      const travel = travelCost(path, homePath);
      if (travel >= looseCost) continue;
      const workTicks = (path.length + homePath.length) * 3 + CUT_TICKS + 24 + c.moveCooldown;
      if (c.hunger + workTicks * 0.035 >= 48) continue;
      candidates.push({ tree: { id: tree.id, x: tree.x, y: tree.y }, target, path,
        score: tree.exhaustion * 1.3 + (1 - tree.vitality) * 1.4 - travel });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] ?? null;
}

export function cuttingAvailable(world) {
  const c = world.character, target = c.cutTarget;
  if (!target || world.simulationVersion < 23 || !hasRoom(world)) return false;
  // 迂回中に見えなくなった木やその周囲の変化は、近づいてから確かめる。
  if (distance(c, target) > 6) return true;
  const tree = world.trees.find(tree => tree.id === target.id && tree.x === target.x && tree.y === target.y);
  return Boolean(suitableTree(world, tree) && cuttingFootIsClear(world, tree, c.target) && foodRemains(world));
}

/** 一束を取り出した残りだけを倒木へ残す。葉・木陰・記録も実伐採時に一度更新する。 */
export function completeWoodcutting(world) {
  const c = world.character, target = c.cutTarget;
  if (!cuttingAvailable(world) || !cuttingFootIsClear(world, target, c)) return false;
  const tree = world.trees.find(tree => tree.id === target.id && tree.x === target.x && tree.y === target.y);
  const wood = leaveDeadwood(world, tree, LEAF_BUNDLE);
  if (!wood) return false;
  world.trees = world.trees.filter(item => item.id !== tree.id);
  const root = tileAt(world, tree.x, tree.y);
  addGroundMaterial(world, root, 'leaf', tree.growth * 0.3, tree);
  updateShade(world);
  c.carrying = 'twig'; c.materialKind = 'twig';
  if (world.simulationVersion >= 36) c.carriedTraits = materialProfile(tree.heritage);
  c.carryingFrom = { x: tree.x, y: tree.y };
  world.stats.materialsGathered += 1;
  world.stats.treesFelled += 1;
  recordEventAt(world, 'tree-fell', `木を伐り、寝床用の小枝を一束取った（${tree.x + 1}, ${tree.y + 1}）。`, tree, { treeId: tree.id });
  return true;
}
