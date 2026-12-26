import { clamp } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { tileAt } from '../simulation/spatial.js';
import { FIREFLY_FADE_TICKS, FIREFLY_RADIUS } from '../simulation/fireflies.js';

export function fireflyVisibility(firefly) {
  // 出現途中で雨が来た場合も、消灯開始時の明るさから減らしていく。
  const enteredAtAge = firefly.age - (FIREFLY_FADE_TICKS - firefly.fadeTicks);
  return firefly.phase === 'fade'
    ? clamp(enteredAtAge / FIREFLY_FADE_TICKS) * clamp(firefly.fadeTicks / FIREFLY_FADE_TICKS)
    : clamp(firefly.age / FIREFLY_FADE_TICKS);
}

function rhythm(tick, id, delay = 0) {
  const period = 32 + id % 13;
  const phase = ((tick + id * 11) % period) / period - delay;
  return (1 + Math.sin(phase * Math.PI * 2)) / 2;
}

/** 先に来た蛍の元の調子を聞く。描画順や前のコマには依存しない。 */
export function fireflyPulse(firefly, world) {
  let pulse = 0, remaining = 1, company = 0;
  const byArrival = world.fireflies.slice().sort((a, b) => a.id - b.id);
  for (const other of byArrival) {
    if (other.id === firefly.id) continue;
    const distance = Math.hypot(firefly.x - other.x, firefly.y - other.y) / (2 * FIREFLY_RADIUS);
    if (distance >= 1) continue;
    const strength = (1 - distance * distance) * fireflyVisibility(other);
    company = Math.max(company, strength);
    if (other.id < firefly.id) {
      // 近くでほぼ同時、飛行圏の端で最大四分の一拍遅れて光る。
      const share = remaining * strength;
      pulse += share * rhythm(world.tick, other.id, distance / 4);
      remaining -= share;
    }
  }
  return { pulse: pulse + remaining * rhythm(world.tick, firefly.id), company };
}

// 一つの足あとの真上ではその色に、境目では周りの色に滑らかに移る。
export function reflectedPetals(world, firefly) {
  if (!world.tiles) return;
  let strength = 0, color;
  for (let y = Math.ceil(firefly.y - FIREFLY_RADIUS); y <= firefly.y + FIREFLY_RADIUS; y++) {
    for (let x = Math.ceil(firefly.x - FIREFLY_RADIUS); x <= firefly.x + FIREFLY_RADIUS; x++) {
      const glow = tileAt(world, x, y)?.flowerGlow;
      if (!glow) continue;
      const range = Math.hypot(firefly.x - x, firefly.y - y) / FIREFLY_RADIUS;
      if (range >= 1) continue;
      const weight = glow.strength * (1 - range) ** 2;
      strength += weight;
      color = color ? mixColor(color, glow.color, weight / strength) : glow.color;
    }
  }
  return color && { color, strength: clamp(strength) };
}
