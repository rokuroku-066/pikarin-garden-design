import { mixColor } from '../core/color.js';

// 天気を記録していない場面では時刻と季節から空と草の色だけを決める。
export function paintMemoryLandscape(ctx, x, { phase, index }, foot = 32) {
  const sky = { 朝: '#b1dfdf', 昼: '#9edaf2', 夕方: '#f4ac92', 夜: '#414e79' }[phase];
  const grass = ['#bdde8a', '#94cf7a', '#e8c275', '#b6cbae'][index];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = mixColor(sky, phase === '夜' ? '#bd9ab7' : '#fff3bc', i / 5);
    ctx.fillRect(x, i * 9, 64, 9);
  }
  ctx.fillStyle = mixColor(grass, sky, phase === '夜' ? 0.68 : 0.08);
  ctx.fillRect(x, 35, 64, 13);
  ctx.fillStyle = mixColor(grass, '#274840', phase === '夜' ? 0.7 : 0.34);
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
