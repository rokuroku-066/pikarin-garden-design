import { hash } from './pixels.js';

// 一粒が消えるまで次の粒を待てる時間幅。マスごとに区切りをずらし、
// 各区間のどこでどの大きさの雨粒が届くかを表示用の時刻だけから求める。
const INTERVAL = 1600;

export function rainDrop(h, time, shade, depth) {
  const local = time + h % INTERVAL;
  const grain = hash(Math.floor(local / INTERVAL), h);
  if ((grain >>> 24) / 256 >= (1 - shade) / 5) return null;
  const age = local % INTERVAL - (grain & 511);
  const size = ((grain >>> 9) & 31) / 31;
  const progress = age / (720 + 360 * size);
  if (progress < 0 || progress >= 1) return null;
  return { progress, spread: (1 + size + depth) / 4,
    u: (((grain >>> 14) & 31) + .5) / 32, v: (((grain >>> 19) & 31) + .5) / 32 };
}

// 着水した点から雫が跳ね、横長の輪は大きくなるにつれて両側の弧だけが残る。
function drawRipple(ctx, tile, drop, cx, cy, onWater, reflection) {
  const { progress, spread } = drop;
  const point = (dx, dy) => {
    if (onWater(cx + dx, cy + dy)) ctx.fillRect(cx + dx, cy + dy, 1, 1);
  };
  ctx.fillStyle = reflection ?? (progress < .2 ? '#f2fff1' : progress < .55 ? '#c6ebe3' : '#93d7da');
  if (progress < .1) {
    point(0, 0);
    point(0, -1);
    return;
  }
  if (progress < .24) {
    const side = drop.u < .5 ? -1 : 1;
    point(2 * side, -2);
    if (spread > .5) point(-2 * side, -2);
  }
  const rx = Math.max(1, Math.round(tile * spread * progress));
  const ry = Math.ceil(rx / 3);
  for (let dx = -rx; dx <= rx; dx++) {
    if (progress > .78 && Math.abs(dx) < rx * .55) continue;
    const dy = Math.round(ry * Math.sqrt(1 - (dx / rx) ** 2));
    point(dx, dy);
    if (dy) point(dx, -dy);
  }
}

export function drawPondRipples(ctx, world, x, y, tile, time, seed) {
  const px = x * tile, py = y * tile;
  // 縦半径は最大でマスの1/4。左右にはみ出す輪を、隣の水面を描くときに続ける。
  for (let column = Math.max(0, x - 1); column <= Math.min(world.width - 1, x + 1); column++) {
    const cell = world.tiles[y * world.width + column];
    if (cell?.terrain !== 'water') continue;
    const drop = rainDrop(hash(column, y, seed), time, cell.shade ?? 0, world.hydrology?.level ?? 0);
    if (!drop) continue;
    const cx = column * tile + Math.floor(tile * (.25 + drop.u / 2));
    const cy = py + Math.floor(tile * (.25 + drop.v / 2));
    drawRipple(ctx, tile, drop, cx, cy, u => u >= px && u < px + tile);
  }
}

export function drawPuddleRipple(ctx, px, py, tile, h, time, cell, onWater, reflection) {
  const drop = rainDrop(h, time, cell.shade ?? 0, cell.puddle);
  if (!drop) return;
  const x = Math.floor(tile * drop.u), y = Math.floor(tile * drop.v);
  if (onWater(x, y)) {
    drawRipple(ctx, tile, drop, px + x, py + y, (u, v) => onWater(u - px, v - py), reflection);
  }
}
