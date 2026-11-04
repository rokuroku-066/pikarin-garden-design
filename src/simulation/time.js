import { TICKS_PER_DAY } from '../core/config.js';

export function dayInfo(world) {
  const elapsed = world.tick + TICKS_PER_DAY / 4;
  const dayTick = elapsed % TICKS_PER_DAY;
  const totalMinutes = Math.floor(dayTick * 1440 / TICKS_PER_DAY);
  const hour = Math.floor(totalMinutes / 60);
  const phase = hour >= 6 && hour < 10 ? '朝' : hour >= 10 && hour < 17 ? '昼'
    : hour >= 17 && hour < 20 ? '夕方' : '夜';
  return { day: Math.floor(elapsed / TICKS_PER_DAY) + 1, hour, minute: totalMinutes % 60, phase };
}

export function daylight(world) {
  const { hour } = dayInfo(world);
  if (hour < 6 || hour >= 20) return 0;
  const weatherFactor = world.weather === 'sunny' ? 1 : world.weather === 'cloudy' ? 0.55 : 0.22;
  const edgeFactor = hour < 8 || hour >= 18 ? 0.65 : 1;
  return weatherFactor * edgeFactor;
}
