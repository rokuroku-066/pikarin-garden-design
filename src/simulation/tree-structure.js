import { clamp } from '../core/config.js';
import { traitValue } from './heritage.js';

// 根元相対のセル単位。地面の方位は0=東から時計回り、zは地面からの高さ。
const DIAGONAL = Math.SQRT1_2;
const DIRECTIONS = [[1, 0], [DIAGONAL, DIAGONAL], [0, 1], [-DIAGONAL, DIAGONAL],
  [-1, 0], [-DIAGONAL, -DIAGONAL], [0, -1], [DIAGONAL, -DIAGONAL]];
const MAX_BRANCHES = 6;
const CHILD_LENGTH = 0.75;
const SECOND_CHILD_AT = 0.45;
const MIN_BIRTH_LIGHT = 0.18;
const EXTENSION_RATE = 0.004;
const EXTENSION_COST = 0.012;
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function neutralBranches(tree) {
  const length = clamp(finite(tree.growth));
  return [{ parent: -1, direction: 4, length }, { parent: -1, direction: 0, length }];
}

/** 初期/旧保存の中立な2主枝。未知の過去を推測せず、乱数と日陰に触れない。 */
export function initializeTreeStructure(tree, { overwrite = false } = {}) {
  if (overwrite || !Array.isArray(tree.branches)) tree.branches = neutralBranches(tree);
  return tree.branches;
}

/** 入力不変。主枝は1セル、子は.75セル。子の付け根は伸び切った親先端。 */
export function branchSegments(tree) {
  const branches = tree.branches ?? neutralBranches(tree);
  const segments = [], trunkHeight = (1.6 + 0.4 * clamp(finite(tree.growth)))
    * (1 + (traitValue(tree, 'height') - 0.5) * 0.30);
  const spread = 1 + (traitValue(tree, 'branchSpread') - 0.5) * 0.24;
  for (let index = 0; index < branches.length; index++) {
    const branch = branches[index], length = clamp(finite(branch.length));
    const parent = branch.parent, depth = parent === -1 ? 1 : 2;
    const from = parent === -1 ? { x: 0, y: 0, z: trunkHeight } : { ...segments[parent].to };
    const [dx, dy] = DIRECTIONS[branch.direction];
    const span = length * (depth === 1 ? 1 : CHILD_LENGTH) * spread;
    segments.push({ index, parent, direction: branch.direction, length, depth, from,
      to: { x: from.x + dx * span, y: from.y + dy * span, z: from.z + length * (depth === 1 ? 0.3 : 0.25) } });
  }
  return segments;
}

/** 子の実伸長だけで旧形から移る。主枝だけなら厳密に0。 */
export function structureBlend(tree) {
  return clamp((tree.branches ?? []).reduce((sum, branch) => sum + (branch.parent < 0 ? 0 : branch.length), 0) / 2);
}

/** 共通の葉中心/量。x/y/zとradiusはセル単位、描画への投影はrendererが行う。 */
export function treeCrownLobes(tree, seasonalFoliage = 1) {
  const foliage = clamp(finite(tree.growth)) * Math.sqrt(clamp(finite(tree.vitality, 1))) * clamp(seasonalFoliage);
  const segments = branchSegments(tree), lobes = [];
  for (let parent = 0; parent < 2; parent++) {
    const children = segments.filter(segment => segment.parent === parent);
    const total = children.reduce((sum, child) => sum + child.length, 0);
    const mainWeight = 0.5 / (1 + total);
    const add = (segment, weight) => {
      if (weight > 0) lobes.push({ index: segment.index, ...segment.to,
        radius: 2.33 * Math.sqrt(weight) * foliage * (1 + (traitValue(tree, 'leafWidth') - 0.5) * 0.16), weight });
    };
    add(segments[parent], mainWeight);
    for (const child of children) add(child, mainWeight * child.length);
  }
  return lobes;
}

/** 落葉の名目量3.4を保存枝の地面座標へ配る。世界・枝・乱数は変更しない。 */
export function treeLitterCoefficients(tree) {
  const legacy = [[0, 0, 1], [-1, 0, 0.6], [1, 0, 0.6], [0, -1, 0.6], [0, 1, 0.6]];
  const blend = structureBlend(tree);
  if (blend === 0) return legacy.map(([dx, dy, coefficient]) => ({ dx, dy, coefficient }));
  const cells = new Map();
  const add = (dx, dy, coefficient) => {
    if (coefficient <= 0) return;
    const key = dx + ',' + dy, previous = cells.get(key);
    if (previous) previous.coefficient += coefficient;
    else cells.set(key, { dx, dy, coefficient });
  };
  for (const [dx, dy, coefficient] of legacy) add(dx, dy, coefficient * (1 - blend));
  // zや表示用の揺れは使わず、小数xyを隣接4セルへ連続的に配分する。
  for (const lobe of treeCrownLobes(tree)) {
    const left = Math.floor(lobe.x), top = Math.floor(lobe.y);
    const fractionX = lobe.x - left, fractionY = lobe.y - top;
    const amount = 3.4 * blend * lobe.weight;
    for (let y = 0; y <= 1; y++) for (let x = 0; x <= 1; x++) {
      add(left + x, top + y, amount * (x ? fractionX : 1 - fractionX) * (y ? fractionY : 1 - fractionY));
    }
  }
  return [...cells.values()].sort((a, b) => a.dy - b.dy || a.dx - b.dx);
}

/** 一環境更新だけ共有する派生形。世界や永続キャッシュへ保存しない。 */
export function prepareTreeCrown(tree, seasonalFoliage = 1) {
  const foliage = clamp(finite(tree.growth)) * Math.sqrt(clamp(finite(tree.vitality, 1))) * clamp(seasonalFoliage);
  const blend = structureBlend(tree), legacyRadius = foliage * 3.5
    * (1 + (traitValue(tree, 'leafWidth') - 0.5) * 0.16);
  const lobes = blend > 0 ? treeCrownLobes(tree, seasonalFoliage) : [];
  const extent = lobes.reduce((maximum, lobe) => Math.max(maximum, Math.hypot(lobe.x, lobe.y) + legacyRadius), legacyRadius);
  return { x: tree.x, y: tree.y, foliage, blend, legacyRadius, lobes, bounds: Math.ceil(extent) };
}

/** 他木だけの評価にも使う純粋関数。中立では従来の演算順と円形日陰を保つ。 */
export function treeShadeAt(tree, x, y, seasonalFoliage = 1, prepared = null) {
  const crown = prepared ?? prepareTreeCrown(tree, seasonalFoliage);
  const dx = x - crown.x, dy = y - crown.y, radius = crown.legacyRadius;
  const range = Math.sqrt(dx * dx + dy * dy);
  const legacy = range <= radius ? (1 - range / (radius + 0.5)) * crown.foliage * 0.78 : 0;
  if (crown.blend === 0) return legacy;
  let structured = 0;
  for (const lobe of crown.lobes) {
    const lx = dx - lobe.x, ly = dy - lobe.y, distance = Math.sqrt(lx * lx + ly * ly);
    if (distance <= radius) structured += (1 - distance / (radius + 0.5)) * crown.foliage * 0.78 * lobe.weight;
  }
  return legacy + (structured - legacy) * crown.blend;
}

function otherConditions(tree, point, canopies, foliage) {
  let shade = 0, pressure = 0;
  for (const other of canopies) {
    if (other.tree.id === tree.id) continue;
    shade += treeShadeAt(other.tree, point.x, point.y, foliage, other.crown);
    pressure += Math.max(0, 1 - Math.hypot(point.x - other.tree.x, point.y - other.tree.y) / 3)
      * other.tree.growth * other.tree.vitality;
  }
  return { light: 1 - clamp(shade), room: 1 / (1 + pressure) };
}

function tieOrder(shape, index, parent, direction) {
  let value = (shape >>> 0) ^ Math.imul(index + 1, 374761393) ^ Math.imul(parent + 1, 668265263);
  value = Math.imul(value ^ (direction + 1), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

function nextChild(world, tree, segments, canopies, foliage) {
  let best = null;
  for (let parent = 0; parent < 2; parent++) {
    const main = segments[parent], children = segments.filter(segment => segment.parent === parent);
    if (main.length < 1 || children.length >= 2 || (children.length === 1 && children[0].length < SECOND_CHILD_AT)) continue;
    const origin = { x: tree.x + main.to.x, y: tree.y + main.to.y };
    if (otherConditions(tree, origin, canopies, foliage).light <= 0) continue;
    const [mx, my] = DIRECTIONS[main.direction];
    for (let direction = 0; direction < 8; direction++) {
      if (children.some(child => child.direction === direction)) continue;
      const [dx, dy] = DIRECTIONS[direction];
      // 幹の内側へ折り返さず、先端から側方または外側へ分かれる。
      if (dx * mx + dy * my < -1e-9) continue;
      const span = CHILD_LENGTH * (1 + (traitValue(tree, 'branchSpread') - 0.5) * 0.24);
      const point = { x: tree.x + main.to.x + dx * span, y: tree.y + main.to.y + dy * span };
      if (point.x < 0 || point.x > world.width - 1 || point.y < 0 || point.y > world.height - 1) continue;
      const condition = otherConditions(tree, point, canopies, foliage);
      if (condition.light < MIN_BIRTH_LIGHT) continue;
      // 系統の開き方を弱い選好にし、実際の光と空間を優先する。
      const affinity = (traitValue(tree, 'branchSpread') - 0.5) * (1 - (dx * mx + dy * my)) * 0.12;
      const score = condition.light * condition.room * (1 + affinity);
      const tie = tieOrder(tree.shape, segments.length, parent, direction);
      if (!best || score > best.score || (score === best.score && tie > best.tie)) best = { parent, direction, score, tie };
    }
  }
  return best;
}

/** 保存済み方向を変えず実同化量から伸長する。実/材料/乱数は変えない。 */
export function growTreeBranches(world, tree, { assimilation, season, canopies }) {
  initializeTreeStructure(tree);
  tree.branches[0].length = tree.growth;
  tree.branches[1].length = tree.growth;
  const result = { added: 0, extended: 0, exhaustionAdded: 0 };
  const budget = EXTENSION_RATE * Math.max(0, finite(assimilation)) * tree.vitality * season.growthFactor;
  if (tree.growth < 1 || tree.vitality <= 0.035 || budget <= 0) return result;
  // snapshotの並びを逆にしても浮動小数点の加算順と方向の同点判定を保つ。
  canopies = canopies.slice().sort((a, b) => a.tree.id - b.tree.id);
  let segments = branchSegments(tree);
  if (tree.branches.length < MAX_BRANCHES) {
    const next = nextChild(world, tree, segments, canopies, season.foliage);
    if (next) {
      tree.branches.push({ parent: next.parent, direction: next.direction, length: 0 });
      result.added = 1;
      segments = branchSegments(tree);
    }
  }
  const growing = segments.filter(segment => segment.parent >= 0 && segment.length < 1);
  for (const segment of growing) {
    const point = { x: tree.x + segment.to.x, y: tree.y + segment.to.y };
    const condition = otherConditions(tree, point, canopies, season.foliage);
    const amount = Math.min(1 - segment.length, budget / growing.length * condition.light * condition.room);
    tree.branches[segment.index].length += amount;
    result.extended += amount;
  }
  const before = tree.exhaustion;
  tree.exhaustion = clamp(tree.exhaustion + result.extended * EXTENSION_COST);
  result.exhaustionAdded = tree.exhaustion - before;
  return result;
}
