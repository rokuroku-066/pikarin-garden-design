import { clamp } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { tileAt } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';
import { FIREFLY_FADE_TICKS, FIREFLY_RADIUS } from '../simulation/fireflies.js';

function visibility(firefly) {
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
    const strength = (1 - distance * distance) * visibility(other);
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

export function fireflyPoint(firefly, tile) {
  return { x: Math.round((firefly.x + .5) * tile),
    y: Math.round((firefly.y + .5) * tile) - (tile <= 8 ? 5 : 7) };
}

export function drawFirefly(ctx, firefly, world, tile, focused = false) {
  const appearance = visibility(firefly);
  if (appearance === 0) return;
  focused = focused && firefly.phase === 'glow';
  const { pulse, company } = fireflyPulse(firefly, world);
  const glow = (focused ? 0.64 + 0.36 * pulse : 0.16 + 0.84 * pulse) * appearance * (daylight(world) > 0 ? 0.35 : 1);
  const compact = tile <= 8;
  const { x, y } = fireflyPoint(firefly, tile);
  const mark = (color, alpha, dx, dy, width = 1, height = 1) => {
    ctx.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
    ctx.fillRect(x + dx, y + dy, width, height);
  };
  // 夜の暗転後も光を読めるよう、整数ドットの芯と段階的な光を広げる。
  const radius = compact ? 3 : 4;
  const light = (size, color, alpha) => {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = color;
    for (let row = -size; row <= size; row++) {
      const span = Math.round(Math.sqrt(size * size - row * row));
      ctx.fillRect(x - span, y + row, span * 2 + 1, 1);
    }
    ctx.restore();
  };
  const reflection = reflectedPetals(world, firefly);
  if (focused) {
    // 離れた瞬きと区別できるよう、羽を縁取り、同じ明滅に合わせて光の輪を広げる。
    light(radius * 4 + Math.round(radius * pulse), '#e7f787', glow * .10);
    light(radius * 3, '#fcf881', glow * .16);
    light(radius * 2, '#fbff8e', glow * .20);
    light(radius + Math.round(radius * pulse), '#fff98a', glow * .24);
    for (const side of [-1, 1]) {
      mark('58,78,63', .85, side * 4 - 2, -4, 5, 4);
      mark('255,251,201', glow, side * 4 - 1, -3, 3, 2);
      mark('255,251,201', glow, side * 3 - 1, -2, 3, 2);
      const dx = side * radius * 3, dy = side * radius;
      mark('255,251,181', glow, dx, dy - 2, 1, 5);
      mark('255,251,181', glow, dx - 1, dy, 3, 1);
    }
  }
  if (reflection) {
    const shine = glow * Math.sqrt(reflection.strength);
    light(radius + Math.round(radius * pulse), reflection.color, shine * .42);
    ctx.save();
    ctx.fillStyle = reflection.color;
    ctx.globalAlpha *= Math.sqrt(shine * appearance);
    for (const side of [-1, 1]) {
      ctx.fillRect(x + side * 3 - 1, y - 1, 3, 2);
      ctx.fillRect(x + side * 4 - 1, y - 2, 3, 1);
      ctx.fillRect(x + side * 5, y - 3, 1, 1);
    }
    ctx.restore();
  }
  if (company > 0) {
    const halo = company * glow * pulse;
    // 外側は明滅の山でだけふくらませ、芯の近くほど明るくする。
    light(radius * 2, '#ffd44e', halo * pulse * 0.12);
    light(Math.round(radius * 1.4), '#ffd44e', halo * 0.24);
    mark('255,243,152', halo * 0.62, -radius, 0, radius * 2 + 1);
    mark('255,243,152', halo * 0.62, 0, -radius, 1, radius * 2 + 1);
  }
  for (let row = -radius; row <= radius; row++) {
    const span = radius - Math.abs(row);
    mark('204,240,111', glow * 0.22, -span, row, span * 2 + 1);
  }
  mark('222,249,137', glow * 0.48, -2, -1, 5, 3);
  mark('222,249,137', glow * 0.48, -1, -2, 3, 1);
  mark('222,249,137', glow * 0.48, -1, 2, 3, 1);
  // 羽の反射は芯から離し、暗くなる間は小さな頭だけを残す。
  mark('53,72,60', appearance * 0.85, 0, -2);
  mark('248,238,147', glow * 0.72, -2, -2);
  mark('248,238,147', glow * 0.72, 2, -2);
  mark('238,255,166', glow * 0.8, -1, -1, 3, 3);
  mark('255,255,218', glow, -1, 0, 3);
  if (!compact) {
    mark('255,255,216', glow, 0, -1);
    mark('255,255,216', glow, 0, 1);
  }
}
