import { mixColor } from '../core/color.js';

// 小花の茎・種の芯と区別する、斜めに浮いた一片の光。
function petal(ctx, x, y, direction, color) {
  ctx.fillStyle = mixColor(color, '#6e4354', 0.36);
  ctx.fillRect(x - 1, y, 3, 2);
  ctx.fillRect(x + direction, y - 1, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(x - 1, y, 3, 1);
  ctx.fillRect(x + Math.min(0, direction), y - 1, 2, 1);
  ctx.fillStyle = '#fffcea';
  ctx.fillRect(x, y, 1, 1);
}

export function drawTrail(ctx, glow, centerX, centerY, tile, hash, time, night) {
  // 足あとを道の両脇に散らし、風やスクロールで位置を変えない。
  const dir = hash & 1 ? 1 : -1;
  const x = centerX + dir * Math.floor(tile / 4);
  const y = centerY + ((hash >>> 8) % 5) - 2;
  const { color, strength } = glow;
  ctx.save();
  const pulse = Math.sin(time / 750 + (hash % 17));
  const shine = Math.sqrt(strength);
  ctx.globalAlpha = shine * (night ? 0.48 + 0.14 * pulse : 0.18);
  ctx.fillStyle = color;
  ctx.fillRect(x - 3, y - 1, 7, 3);
  ctx.fillRect(x - 2, y - 2, 5, 5);
  ctx.globalAlpha = shine;
  petal(ctx, x, y, dir, color);
  ctx.fillStyle = color;
  const other = 2 * centerX - x;
  ctx.fillRect(other, centerY - dir, 2, 1);
  ctx.fillRect(other, centerY - dir - 1, 1, 1);
  if (night) {
    ctx.fillStyle = '#fffde6';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
    ctx.fillRect(other, centerY - dir, 1, 1);
  }
  ctx.restore();
}

function blossom(ctx, x, y, color) {
  const edge = mixColor(color, '#633347', 0.55);
  const petals = [[0, -3], [3, -1], [2, 2], [-2, 2], [-3, -1]];
  for (const [dx, dy] of petals) {
    ctx.fillStyle = edge;
    ctx.fillRect(x + dx - 2, y + dy - 1, 5, 3);
    ctx.fillRect(x + dx - 1, y + dy - 2, 3, 5);
  }
  for (const [dx, dy] of petals) {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx - 1, y + dy - 1, 3, 3);
    ctx.fillStyle = '#fff8ee';
    ctx.fillRect(x + dx - 1, y + dy - 1, 1, 1);
  }
  ctx.fillStyle = '#ffcc4d';
  ctx.fillRect(x - 1, y - 1, 3, 3);
  ctx.fillStyle = '#fffcd8';
  ctx.fillRect(x - 1, y - 1, 2, 1);
}

// 本体と同じ原点・左右反転・成長倍率で描く。手元や目の上には重ねない。
export function drawFlowerLight(ctx, color, strength, time, reunion) {
  ctx.save();
  ctx.globalAlpha = Math.sqrt(strength);
  for (const side of [-1, 1]) {
    const phase = time / 620 + side * 1.7;
    const x = 22 + side * (12 + Math.round(2 * Math.sin(phase)));
    const y = Math.round(3 * Math.cos(phase));
    petal(ctx, x, y, side, color);
    ctx.fillStyle = color;
    ctx.fillRect(x - side * 3, y - 3, 1, 1);
  }
  if (reunion) blossom(ctx, 22, Math.round(Math.sin(time / 360)) - 4, color);
  ctx.restore();
}
