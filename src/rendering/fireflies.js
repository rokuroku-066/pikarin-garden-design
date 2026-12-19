import { clamp } from '../core/config.js';
import { daylight } from '../simulation/time.js';
import { FIREFLY_FADE_TICKS } from '../simulation/fireflies.js';

/** 保存された個体の年齢・消灯時間から描く。装飾時刻や描画回数で点滅を進めない。 */
export function drawFirefly(ctx, firefly, world, tile) {
  // 出現途中で雨が来た場合も、消灯開始時の明るさから減らしていく。
  const enteredAtAge = firefly.age - (FIREFLY_FADE_TICKS - firefly.fadeTicks);
  const appearance = firefly.phase === 'fade'
    ? clamp(enteredAtAge / FIREFLY_FADE_TICKS) * clamp(firefly.fadeTicks / FIREFLY_FADE_TICKS)
    : clamp(firefly.age / FIREFLY_FADE_TICKS);
  if (appearance === 0) return;
  const phase = ((world.tick + firefly.id * 11) % (32 + firefly.id % 13))
    / (32 + firefly.id % 13) * Math.PI * 2;
  const pulse = (1 + Math.sin(phase)) / 2;
  const glow = (0.16 + 0.84 * pulse) * appearance * (daylight(world) > 0 ? 0.35 : 1);
  const compact = tile <= 8;
  const x = Math.round((firefly.x + 0.5) * tile);
  const y = Math.round((firefly.y + 0.5) * tile) - (tile <= 8 ? 5 : 7);
  const mark = (color, alpha, dx, dy, width = 1, height = 1) => {
    ctx.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
    ctx.fillRect(x + dx, y + dy, width, height);
  };
  // 夜の暗転後も光を読めるよう、整数ドットの芯と段階的な光を広げる。
  const radius = compact ? 3 : 4;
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
