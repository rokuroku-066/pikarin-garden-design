import { clamp } from '../core/config.js';
import { butterfliesActive } from '../simulation/pollinators.js';

const mark = (ctx, color, x, y, width = 1, height = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
};
const hash = (x, y) => (Math.imul(x + 53, 374761393) ^ Math.imul(y + 71, 668265263)) >>> 0;

// 雪の境界はセルをまたぐ広い斑にする。画素ごとの抽選で白い点を散らさない。
function snowField(x, y) {
  const gx = x / 1.7, gy = y / 1.7, ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const value = (dx, dy) => hash(ix + dx, iy + dy) % 997 / 997;
  const top = value(0, 0) * (1 - sx) + value(1, 0) * sx;
  const bottom = value(0, 1) * (1 - sx) + value(1, 1) * sx;
  return top * (1 - sy) + bottom * sy;
}

/** 固定した岸の低さから生じた実水量を、池につながる帯として描く。 */
export function drawShallow(ctx, world, cell, x, y, tile, time) {
  const amount = cell.shallow ?? 0;
  if (!(amount > 0.035)) return;
  const waterAt = (dx, dy) => {
    const xx = x + dx, yy = y + dy;
    return xx >= 0 && yy >= 0 && xx < world.width && yy < world.height
      && world.tiles[yy * world.width + xx]?.terrain === 'water';
  };
  const north = waterAt(0, -1), south = waterAt(0, 1), west = waterAt(-1, 0), east = waterAt(1, 0);
  if (!north && !south && !west && !east) return;
  const extent = Math.max(1, Math.round(amount * tile));
  for (let row = 0; row < tile; row++) {
    let start = -1;
    for (let column = 0; column <= tile; column++) {
      const d = Math.min(north ? row : tile, south ? tile - 1 - row : tile,
        west ? column : tile, east ? tile - 1 - column : tile);
      const wet = column < tile && d < extent - Number(hash(x * tile + column, y * tile + row) % 7 === 0 && extent > 2);
      if (wet && start < 0) start = column;
      if (!wet && start >= 0) {
        mark(ctx, '#85b8b5', x * tile + start, y * tile + row, column - start); start = -1;
      }
    }
  }
  if (extent > 2) {
    const h = hash(x, y), shift = Math.floor(time / 700 + h % 5) % 2;
    const xx = x * tile + (west ? 1 : east ? tile - extent : 2);
    const yy = y * tile + (north ? 1 : south ? tile - extent : tile >> 1);
    mark(ctx, '#c2ddd4', xx, yy + shift, Math.min(extent - 1, 3));
  }
}

/** 保存された積雪量から固定した雪の斑を育てる。通行した跡は雪の上にも残る。 */
export function drawSnow(ctx, cell, x, y, tile) {
  const snow = cell.snow ?? 0;
  if (!(snow > 0.02)) return;
  const amount = clamp(snow * 1.25);
  const color = (cell.shade ?? 0) > 0.35 ? '#cddfe2' : '#e8efea';
  const px = x * tile, py = y * tile;
  for (let row = 0; row < tile; row += 2) {
    let start = -1;
    for (let column = 0; column <= tile; column += 2) {
      const covered = column < tile && snowField(x + column / tile, y + row / tile) < amount;
      if (covered && start < 0) start = column;
      if (!covered && start >= 0) { mark(ctx, color, px + start, py + row, column - start, 2); start = -1; }
    }
  }
  if (cell.footprints > 0.06) {
    const depth = cell.footprints > 0.25 ? '#8da5a5' : '#b2c8cc';
    mark(ctx, depth, px + Math.floor(tile / 2) - 2, py + Math.floor(tile / 2) - 1, 1, 2);
    mark(ctx, depth, px + Math.floor(tile / 2) + 1, py + Math.floor(tile / 2) + 1, 1, 2);
  }
}

export function drawWindSeed(ctx, seed, tile, time) {
  const airborne = seed.flight > 0;
  const x = Math.round((seed.x + 0.5) * tile), y = Math.round((seed.y + 0.5) * tile)
    - (airborne ? 5 + Math.floor((time / 240 + seed.id) % 2) : 0);
  mark(ctx, '#866c46', x, y);
  if (airborne) { mark(ctx, '#efe4bd', x - 1, y - 2, 3); mark(ctx, '#c7b98c', x, y - 1); }
}

export function drawButterfly(ctx, butterfly, world, tile, time) {
  const active = butterfliesActive(world);
  const flying = world.simulationVersion >= 41
    ? butterfly.phase === 'wander' || butterfly.phase === 'leave'
      || (butterfly.phase === 'flower' && butterfly.visitTicks === 0)
    : active && butterfly.targetFlowerId !== null && butterfly.visitTicks === 0;
  const x = Math.round((butterfly.x + 0.5) * tile);
  const y = Math.round((butterfly.y + 0.5) * tile) - (flying ? 8 : 4);
  const open = (active || flying) && Math.floor(time / 140 + butterfly.id) % 2 === 0;
  const wing = ['#f4d68f', '#e7b6be', '#d4dcf2'][butterfly.id % 3];
  if (open) {
    mark(ctx, '#8b765b', x - 3, y - 2, 3, 3); mark(ctx, '#8b765b', x + 1, y - 2, 3, 3);
    mark(ctx, wing, x - 3, y - 2, 2, 2); mark(ctx, wing, x + 2, y - 2, 2, 2);
  } else mark(ctx, wing, x + 1, y - 3, 2, 3);
  mark(ctx, '#635c46', x, y - 2, 1, 3);
}

/** 在庫1個につき実1個。鮮度を色で示し、器や素材を無償生成しない。 */
export function drawFoodCache(ctx, cache, tile) {
  const x = Math.round((cache.x + 0.5) * tile), y = Math.round((cache.y + 0.5) * tile);
  const locations = [[-3, 0], [1, 0], [-1, -3]];
  for (const [index, fruit] of cache.fruits.entries()) {
    const [dx, dy] = locations[index];
    mark(ctx, '#817650', x + dx, y + dy + 2, 4);
    const color = fruit.freshness > 0.65 ? '#e1a054' : fruit.freshness > 0.3 ? '#bc8651' : '#8f7958';
    mark(ctx, color, x + dx, y + dy, 3, 3);
    mark(ctx, fruit.freshness > 0.3 ? '#f2c57b' : '#b0a180', x + dx, y + dy);
    mark(ctx, '#68744b', x + dx + 1, y + dy - 1);
  }
}
