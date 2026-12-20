import { mixColor } from '../core/color.js';

// 天気を記録していない場面では時刻と季節から空と草の色だけを決める。
export function paintMemoryGround(ctx, x, { phase, index }, width, height) {
  const sky = { 朝: '#b1dfdf', 昼: '#9edaf2', 夕方: '#f4ac92', 夜: '#414e79' }[phase];
  const grass = ['#bdde8a', '#94cf7a', '#e8c275', '#b6cbae'][index];
  const band = Math.ceil((height - 13) / 4);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = mixColor(sky, phase === '夜' ? '#bd9ab7' : '#fff3bc', i / 5);
    ctx.fillRect(x, i * band, width, band);
  }
  ctx.fillStyle = mixColor(grass, sky, phase === '夜' ? 0.68 : 0.08);
  ctx.fillRect(x, height - 13, width, 13);
  return mixColor(grass, '#274840', phase === '夜' ? 0.7 : 0.34);
}

export function paintMemoryLandscape(ctx, x, when, foot = 32) {
  ctx.fillStyle = paintMemoryGround(ctx, x, when, 64, 48);
  ctx.fillRect(x + foot - 15, 42, 30, 3);
  for (const [dx, y] of [[4, 40], [13, 46], [50, 37], [56, 44]]) {
    ctx.fillRect(x + dx, y, 4, 1);
    ctx.fillRect(x + dx + 1, y - 2, 1, 2);
  }
  ctx.fillStyle = '#fffcec';
  for (const [dx, y] of [[7, 9], [54, 5]]) {
    ctx.fillRect(x + dx - 1, y, 3, 1);
    ctx.fillRect(x + dx, y - 1, 1, 3);
  }
}
