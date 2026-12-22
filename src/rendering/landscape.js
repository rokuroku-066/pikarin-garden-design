import { CREEK_DEPTH } from '../simulation/landscape.js';

function dot(ctx, color, x, y, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawCreek(ctx, world, tile, time) {
  const { width, tiles, landscape: { channels } } = world;
  const half = tile / 2;
  for (let i = 0; i < channels.length; i++) {
    if (channels[i] < CREEK_DEPTH) continue;
    const x = i % width, y = Math.floor(i / width);
    const cx = x * tile + half, cy = y * tile + half;
    const wet = tiles[i].puddle > .05;
    const r = wet && tile === 12 && channels[i] > .55 ? 2 : 1;
    const links = [i - width, x + 1 < width ? i + 1 : -1, i + width, x ? i - 1 : -1];
    for (const bank of [true, false]) {
      const n = bank ? r + 1 : r, size = 2 * n + 1;
      const color = bank ? '#88684a' : wet ? '#59b3c2' : '#b78d5d';
      dot(ctx, color, cx - n, cy - n, size, size);
      if (channels[links[0]] >= CREEK_DEPTH) dot(ctx, color, cx - n, cy - half, size, half);
      if (channels[links[1]] >= CREEK_DEPTH) dot(ctx, color, cx, cy - n, half, size);
      if (channels[links[2]] >= CREEK_DEPTH) dot(ctx, color, cx - n, cy, size, half);
      if (channels[links[3]] >= CREEK_DEPTH) dot(ctx, color, cx - half, cy - n, half, size);
    }
    if (wet) {
      const shift = (Math.floor(time / 380) + i) % 3 - 1;
      dot(ctx, '#c7f4eb', cx - 1 + shift, cy - 1, 2);
      dot(ctx, '#438da6', cx, cy + 1);
    }
  }
}

export function drawLandscape(ctx, world, tile, time = 0) {
  if (!(world.simulationVersion >= 64)) return;
  drawCreek(ctx, world, tile, time);
  for (const p of world.landscape.patches) {
    const x = (p.index % world.width + .5) * tile, y = (Math.floor(p.index / world.width) + .5) * tile;
    if (p.kind === 'grass') {
      dot(ctx, '#358069', x - 1, y - 1, 3, 4);
      dot(ctx, '#4d9e72', x - 3, y - 1, 2, 2);
      dot(ctx, '#4d9e72', x + 1, y - 2, 2, 3);
      dot(ctx, '#bee778', x - 1, y - 3, 2, 3);
      if (p.water > .04) {
        dot(ctx, '#61cbd9', x, y, 2, 2);
        dot(ctx, '#e5fffa', x + 1, y);
      }
    } else {
      dot(ctx, '#674e36', x - 2, y + 2, 4);
      dot(ctx, '#ffe0a4', x - 1, y, 2, 2);
      dot(ctx, '#a74636', x - 3, y - 1, 6, 2);
      dot(ctx, '#e57848', x - 2, y - 2, 4, 2);
      dot(ctx, '#ffebb7', x - 1, y - 2);
    }
  }
  for (const p of world.landscape.buried) {
    const x = (p.x + .5) * tile, y = (p.y + .5) * tile;
    dot(ctx, '#825032', x - 3, y + 1, 6, 2);
    dot(ctx, '#ca9151', x - 2, y, 4, 2);
    dot(ctx, '#f3c573', x - 1, y, 2);
    dot(ctx, '#42652b', x, y - 1);
    dot(ctx, '#8fc450', x + 1, y - 2, 2);
  }
}
