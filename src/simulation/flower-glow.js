import { ENVIRONMENT_INTERVAL } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { surfaceWater } from './hydrology.js';
import { tileAt } from './spatial.js';

// 強さ1の花あかりが乾いた陸で続く歩数と、草のない土に残る時間。
const GLOW_STEPS = 8;
const GLOW_TICKS = 400;

// 花あかりは草に残る色。地面ごとに一色だけ持つ。
export function leaveFlowerGlow(world) {
  const { character: c, personality: p } = world;
  if (!p.flowerGlow) return;
  const tile = tileAt(world, c.x, c.y);
  const color = p.flowerVisits.at(-1).color;
  const previous = tile.flowerGlow;
  const total = (previous?.strength ?? 0) + p.flowerGlow;
  tile.flowerGlow = {
    color: previous ? mixColor(previous.color, color, p.flowerGlow / total) : color,
    strength: Math.min(1, total),
  };
  p.flowerGlow -= (1 + surfaceWater(tile)) / GLOW_STEPS;
  if (p.flowerGlow <= 0) delete p.flowerGlow;
}

export function fadeFlowerGlow(tile, rain) {
  const glow = tile.flowerGlow;
  glow.strength -= ENVIRONMENT_INTERVAL / GLOW_TICKS
    * (1 + tile.wear + surfaceWater(tile) + Number(rain)) / (1 + tile.grass);
  if (glow.strength <= 0) delete tile.flowerGlow;
}

export const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const validStrength = value => Number.isFinite(value) && value > 0 && value <= 1;
