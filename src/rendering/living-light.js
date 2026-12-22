import { mixColor } from '../core/color.js';
import { GLOWING } from '../simulation/living-light.js';

// 画面外も含めた草の連なりを先に求める。強い光から幅優先で枝分かれさせる。
export function nightPaths({ tiles, width }) {
  const paths = new Map();
  for (let i = 0; i < tiles.length; i++) {
    const { lightGrass, flowerGlow, legacyGlow } = tiles[i];
    if (!(lightGrass?.strength >= GLOWING)) continue;
    const point = { power: lightGrass.strength + (flowerGlow?.strength ?? 0) + (legacyGlow?.strength ?? 0),
      neighbors: [], depth: -1 };
    paths.set(i, point);
    const connect = (other, dx, dy) => {
      if (!other) return;
      point.neighbors.push({ next: other, dx, dy });
      other.neighbors.push({ next: point, dx: -dx, dy: -dy });
    };
    if (i % width) connect(paths.get(i - 1), -1, 0);
    connect(paths.get(i - width), 0, -1);
  }
  for (const start of [...paths.values()].sort((a, b) => b.power - a.power)) {
    if (start.depth >= 0) continue;
    start.depth = 0;
    const queue = [start];
    for (const point of queue) {
      for (const { next } of point.neighbors) {
        if (next.depth >= 0) continue;
        next.depth = point.depth + 1;
        queue.push(next);
      }
    }
  }
  return paths;
}

function drawPulse(ctx, x, y, grass, time, path) {
  if (!path?.neighbors.length) return;
  const wave = time ? (.5 + .5 * Math.cos(time / 900 - path.depth * .6)) ** 4 : .5;
  const power = (.6 + .4 * grass.strength) * (.58 + .42 * wave);
  ctx.fillStyle = grass.color;
  ctx.globalAlpha = power * .38;
  ctx.fillRect(x - 5, y - 2, 11, 5);
  ctx.fillRect(x - 3, y - 3, 7, 7);
  ctx.fillRect(x - 2, y - 4, 5, 9);
  for (const { dx, dy } of path.neighbors) {
    const left = x + (dx < 0 ? -6 : dx ? 0 : -1), top = y + (dy < 0 ? -6 : dy ? 0 : -1);
    ctx.globalAlpha = power * .85;
    ctx.fillRect(left, top, dx ? 6 : 3, dy ? 6 : 3);
  }
  ctx.fillStyle = '#fff8df';
  ctx.globalAlpha = power;
  for (const { dx, dy } of path.neighbors) {
    ctx.fillRect(x + dx * 5, y + dy * 5, 1, 1);
  }
  const r = wave > .4 ? 2 : 1;
  ctx.fillRect(x - r, y, r * 2 + 1, 1);
  ctx.fillRect(x, y - r, 1, r * 2 + 1);
  ctx.globalAlpha = 1;
}

// 地面の足あとより低く、同じマスの左右に葉を描く。
export function drawLivingLight(ctx, cell, x, y, tile, time, night, path) {
  const grass = cell.lightGrass, legacy = cell.legacyGlow;
  ctx.save();
  if (grass?.strength >= GLOWING) {
    if (night) drawPulse(ctx, x, y, grass, time, path);
    for (const sign of [-1, 1]) {
      const px = x + sign * (tile / 2 - 2), py = y + sign;
      ctx.fillStyle = '#457744';
      ctx.fillRect(px, py, 1, 3);
      ctx.fillRect(px - sign, py + 1, 1, 1);
      ctx.fillStyle = night ? grass.color : '#cfdf75';
      ctx.fillRect(px, py - 1, 1, 2);
      if (night) {
        ctx.globalAlpha = 0.22 + grass.strength * 0.32;
        ctx.fillRect(px - 2, py - 2, 5, 3);
        ctx.fillRect(px - 1, py - 3, 3, 5);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fffce0';
        ctx.fillRect(px, py - 1, 1, 1);
      }
    }
  }
  if (legacy) {
    ctx.globalAlpha = Math.sqrt(legacy.strength);
    ctx.fillStyle = mixColor(legacy.color, '#654360', 0.42);
    ctx.fillRect(x - 2, y, 5, 2);
    ctx.fillStyle = legacy.color;
    for (const [dx, dy] of [[-2, -1], [1, -1], [-1, -3], [-1, 0]]) ctx.fillRect(x + dx, y + dy, 2, 2);
    ctx.fillStyle = '#fffce0';
    ctx.fillRect(x, y - 1, 1, 1);
    ctx.fillRect(x + 2, y - 3 - Math.round(Math.sin(time / 550)), 1, 1);
  }
  ctx.restore();
}

export function drawPlaces(ctx, world, tile, time) {
  ctx.save();
  for (const p of world.squares) {
    const x = (p.x + 0.5) * tile, y = (p.y + 0.5) * tile;
    const count = p.open ? 12 : 2;
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / count;
      const px = x + Math.round(Math.cos(a) * tile * 0.8), py = y + Math.round(Math.sin(a) * tile * 0.55);
      ctx.fillStyle = '#8c7046';
      ctx.fillRect(px - 1, py, 3, 2);
      ctx.fillStyle = i % 2 ? '#ffda83' : '#fff8d8';
      ctx.fillRect(px - 1, py, 3, 1);
    }
  }
  for (const mark of world.invention.marks) {
    const x = (mark.x + 0.5) * tile, y = (mark.y + 0.5) * tile;
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = '#523524';
      ctx.fillRect(x + i, y + i, 2, 2);
      ctx.fillRect(x + i, y + (mark.shape === 'cross' ? -i : i - 2), 2, 2);
      ctx.fillStyle = '#ffc66b';
      ctx.fillRect(x + i, y + i, 1, 1);
      ctx.fillRect(x + i, y + (mark.shape === 'cross' ? -i : i - 2), 1, 1);
    }
  }
  for (const call of world.invention.calls) {
    if (world.tick - call.tick >= 10) continue;
    const radius = time ? 9 + (world.tick - call.tick) * 2 : 16;
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12;
      const x = (call.x + 0.5) * tile + Math.round(Math.cos(angle) * radius);
      const y = (call.y + 0.5) * tile + Math.round(Math.sin(angle) * radius * 0.6);
      ctx.fillStyle = i % 2 ? '#ffee78' : '#ffffec';
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
    }
  }
  ctx.restore();
}
