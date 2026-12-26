import { dayInfo, seasonInfo } from '../simulation/time.js';
import { paintMemoryGround } from './memory-landscape.js';

export function paintHabitLandscape(ctx, config, item, frame) {
  const then = { config, tick: item.learnedTick };
  const when = { phase: dayInfo(then).phase, index: seasonInfo(then).index, weather: item.weather };
  paintMemoryGround(ctx, 0, when, 112, 52);
  if (item.weather !== 'rain') return;
  ctx.save();
  ctx.strokeStyle = '#e2f4ffb8';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const x = (i * 19 + 5) % 112;
    const y = (i * 17 + frame * 4) % 48;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 1, y + 3);
  }
  ctx.stroke();
  ctx.restore();
}
