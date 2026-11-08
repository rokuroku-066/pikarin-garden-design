import { clamp } from '../core/config.js';
import { branchSegments } from './tree-structure.js';

/** 季節の落葉だけで空地扱いにせず、実際の成長・枝張り・健全さから占有を読む。 */
export function prepareTreeSpace(trees) {
  return trees.map(tree => {
    const reach = branchSegments(tree).reduce((maximum, segment) =>
      Math.max(maximum, Math.hypot(segment.to.x, segment.to.y)), 0);
    return { id: tree.id, x: tree.x, y: tree.y,
      radius: 2.5 + tree.growth * 2.75 + reach * 0.65,
      strength: tree.growth * (0.4 + tree.vitality * 0.6) };
  }).sort((a, b) => a.id - b.id);
}

/** 更新前の同じ占有を全個体へ使う。自己を除き、表示・乱数・世界状態を変更しない。 */
export function treeSpacePressure(point, prepared, excludedId = null) {
  let pressure = 0;
  for (const other of prepared) {
    if (other.id === excludedId) continue;
    const distance = Math.hypot(point.x - other.x, point.y - other.y);
    pressure += Math.max(0, 1 - distance / other.radius) * other.strength;
  }
  return pressure;
}

/** 制限は今後の伸長だけに適用する。隣木の衰弱・伐採・枯死で再び伸びられる。 */
export function treeGrowthSpace(tree, prepared) {
  const pressure = treeSpacePressure(tree, prepared, tree.id);
  return { pressure, limit: clamp(1.08 - pressure * 0.48, 0.35, 1),
    rate: 1 / (1 + pressure * 1.5), branchRate: 1 - clamp(pressure / 0.9) };
}

/** 根元の最低距離や土地条件は呼出元で継続評価する。踏み固められた道を先に避ける。 */
export function seedHasTreeSpace(seed, tile, prepared) {
  return tile.wear < 0.30 && treeSpacePressure(seed, prepared) < 0.62;
}
