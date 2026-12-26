import { FOOTSTEP_WEAR } from '../core/config.js';

// 道の芯が消えてから、踏み固めが一歩分に戻るまでの下草。
export const PATH_WEAR = 0.14;

// ほかの場所を描画する時も、同じマスの観察対象や拾える種を隠さない。
export function cloverExclusions(world) {
  const cells = new Set();
  for (const items of [world.flowers, world.seeds, world.flowerSeeds]) {
    if (!Array.isArray(items)) continue;
    for (const point of items) if (point && !point.flight) cells.add(point.y * world.width + point.x);
  }
  return cells;
}

export function pathClover(cell, hash) {
  if (cell.terrain !== 'land' || cell.flowerGlow || !(cell.visits > 1)
    || !(cell.wear > FOOTSTEP_WEAR && cell.wear <= PATH_WEAR)
    || cell.shallow > 0) return null;
  // 地点ごとの生えやすさを固定し、草が戻ると葉、さらに水分があれば白い花を出す。
  const need = hash / 0x100000000;
  const grass = cell.grass * (1 - (cell.puddle ?? 0));
  if (!(grass > need)) return null;
  return { bloom: grass * cell.moisture > need, side: hash & 1 ? 1 : -1 };
}
