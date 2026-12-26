import { mixColor } from '../core/color.js';
import { oval, sparkle } from './illustration.js';

// 記憶に残った季節と時刻で空と草を染める。天気を記録するのはしぐさの習得時だけ。
export function paintMemoryGround(ctx, x, { phase, index, weather }, width, height) {
  const night = phase === '夜';
  const sky = { 朝: '#aee0de', 昼: '#94d9ed', 夕方: '#f8af94', 夜: '#3f4c79' }[phase];
  const haze = weather === 'rain' ? .65 : weather === 'cloudy' ? .4 : 0;
  const blue = mixColor(sky, night ? '#384663' : '#89a9bb', haze);
  const grass = ['#bdde8a', '#94cf7a', '#e8c275', '#b6cbae'][index];
  const field = mixColor(grass, blue, night ? .68 : .08 + haze * .56);
  const shade = mixColor(field, '#244838', .35);
  ctx.save();
  ctx.translate(x, 0);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  const horizon = height - 14;
  const gradient = ctx.createLinearGradient(0, 0, 0, horizon);
  gradient.addColorStop(0, blue);
  gradient.addColorStop(1, mixColor(night ? '#bd9ab7' : '#fff3bc', blue, haze));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  if (weather === 'sunny') {
    const disk = phase === '朝' ? 20 : width - 24;
    oval(ctx, '#fff4bf', disk, phase === '夕方' ? 19 : 10, 5);
    if (night) oval(ctx, gradient, disk + 2, 8, 4.4);
  } else if (weather) {
    for (const cx of [14, width - 14]) {
      oval(ctx, '#ffffff69', cx, 11, 12, 2.7);
      oval(ctx, '#ffffff47', cx + 2, 9, 6, 4.4);
    }
  }
  if (!haze) {
    sparkle(ctx, 8, 9);
    sparkle(ctx, width - 10, 5);
  }
  oval(ctx, mixColor(field, blue, .36), width * .24, horizon + 5, width * .68, 11);
  oval(ctx, shade, width * .86, horizon + 5, width * .62, 9);
  ctx.fillStyle = field;
  ctx.fillRect(0, horizon, width, height - horizon);
  for (const dx of [5, width * .29, width * .73, width - 6]) {
    const y = height - 3 - dx % 9;
    oval(ctx, shade, dx, y, .81, 2.2, .54);
    oval(ctx, shade, dx - 1.8, y + .2, .65, 1.6, -.73);
  }
  ctx.restore();
  return shade;
}

export function paintMemoryLandscape(ctx, x, when, foot = 32) {
  const shade = paintMemoryGround(ctx, x, when, 64, 48);
  oval(ctx, shade, x + foot, 43, 15, 2.1);
}
