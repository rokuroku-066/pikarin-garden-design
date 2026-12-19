import { FOOTSTEP_WEAR } from '../core/config.js';

// 道の芯が消えてから、踏み固めが一歩分に戻るまでの下草。
export const PATH_WEAR = 0.14;

// ほかの場所を描画する時も、同じマスの観察対象や拾える種を隠さない。
export function cloverExclusions(world) {
  const cells = new Set();
  for (const items of [world.flowers, world.seeds, world.flowerSeeds, world.ornaments]) {
    if (!Array.isArray(items)) continue;
    for (const point of items) if (point && !point.flight) cells.add(point.y * world.width + point.x);
  }
  return cells;
}

export function pathClover(cell, hash) {
  if (cell.terrain !== 'land' || cell.stone || cell.flowerGlow || !(cell.visits > 1)
    || !(cell.wear > FOOTSTEP_WEAR && cell.wear <= PATH_WEAR)
    || cell.shallow > 0) return null;
  // 地点ごとの生えやすさを固定し、草が戻ると葉、さらに水分があれば白い花を出す。
  const need = hash / 0x100000000;
  const grass = cell.grass * (1 - (cell.puddle ?? 0));
  if (!(grass > need)) return null;
  return { bloom: grass * cell.moisture > need, side: hash & 1 ? 1 : -1 };
}

// 8pxのマスにも収まる三つ葉。観察できる小花より低く、芯と色のついた花弁を持たない。
export function drawPathClover(ctx, clover, x, y, tile, hash, colors) {
  const { bloom, side } = clover;
  const size = tile - 6;
  const rootX = x + 3 + (hash >>> 4) % size;
  const rootY = y + 6 + (hash >>> 12) % size;
  const spot = (color, dx, dy, width = 1, height = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(rootX + side * dx - (side < 0 ? width - 1 : 0), rootY + dy, width, height);
  };
  spot(colors.leavesDark, 0, -3, 1, 4);
  spot(colors.leaves, -1, -3);
  spot(colors.leaves, 1, -2);
  for (const [dx, dy] of [[-2, -2], [-1, -5], [2, -1]]) {
    spot(colors.leavesDark, dx - 1, dy, 3);
    spot(colors.leavesDark, dx, dy + 1);
    spot(colors.leaves, dx - 1, dy - 1, 1, 2);
    spot(colors.leaves, dx + 1, dy - 1, 1, 2);
    spot(colors.tuftLight, dx, dy);
  }
  if (!bloom) return;
  spot(colors.leaves, 1, -4, 1, 3);
  spot('#bcaa91', 2, -3);
  spot('#ece1ba', 1, -4, 3);
  spot('#fffbed', 1, -5, 3);
  spot('#fffbed', 2, -6, 1, 3);
}
