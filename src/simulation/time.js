import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY, clamp } from '../core/config.js';

const SEASON_PROFILES = [
  { label: '春', temperature: 17, growthFactor: 1.1, rainFactor: 1.1, foliage: 0.95, dayLength: 14, leafFall: 0.2 },
  { label: '夏', temperature: 28, growthFactor: 1.2, rainFactor: 0.85, foliage: 1, dayLength: 15, leafFall: 0.25 },
  { label: '秋', temperature: 15, growthFactor: 0.85, rainFactor: 1.15, foliage: 0.8, dayLength: 12, leafFall: 1 },
  { label: '冬', temperature: 6, growthFactor: 0.48, rainFactor: 0.75, foliage: 0.48, dayLength: 11, leafFall: 0.3 },
];

// 暦は環境係数だけを連続的に動かす。季節境界で個体や履歴を作り直さない。
export function seasonInfo(world) {
  const elapsed = world.tick / (TICKS_PER_DAY * DAYS_PER_SEASON);
  const offset = Math.max(0, SEASONS.indexOf(world.config.season));
  const index = (Math.floor(elapsed) + offset) % SEASONS.length;
  const progress = elapsed - Math.floor(elapsed);
  const blend = progress * progress * (3 - 2 * progress);
  const current = SEASON_PROFILES[index];
  const next = SEASON_PROFILES[(index + 1) % SEASONS.length];
  const result = { key: SEASONS[index], label: current.label, index, progress,
    year: Math.floor(elapsed / SEASONS.length) + 1 };
  for (const key of ['temperature', 'growthFactor', 'rainFactor', 'foliage', 'dayLength', 'leafFall']) {
    result[key] = current[key] + (next[key] - current[key]) * blend;
  }
  return result;
}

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
  const { hour, minute } = dayInfo(world);
  const time = hour + minute / 60;
  const { dayLength } = seasonInfo(world);
  const sunrise = 13 - dayLength / 2;
  const sunset = 13 + dayLength / 2;
  if (time < sunrise || time >= sunset) return 0;
  const weatherFactor = world.weather === 'sunny' ? 1 : world.weather === 'cloudy' ? 0.55 : 0.22;
  const edgeFactor = 0.45 + 0.55 * clamp(Math.min(time - sunrise, sunset - time) / 2);
  return weatherFactor * edgeFactor;
}
