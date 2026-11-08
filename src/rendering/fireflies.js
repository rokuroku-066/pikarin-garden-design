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
  const glow = (0.12 + 0.88 * pulse * pulse) * appearance * (daylight(world) > 0 ? 0.35 : 1);
  const x = Math.round((firefly.x + 0.5) * tile);
  const y = Math.round((firefly.y + 0.5) * tile) - (tile <= 8 ? 5 : 7);
  const mark = (color, alpha, dx, dy, width = 1, height = 1) => {
    ctx.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
    ctx.fillRect(x + dx, y + dy, width, height);
  };
  // ぼかしや円形gradientを使わず、小さな格子状の光でドット絵を保つ。
  if (tile > 8) {
    mark('177,215,103', glow * 0.1, -3, 0, 7);
    mark('177,215,103', glow * 0.1, 0, -3, 1, 7);
  }
  mark('194,230,116', glow * 0.2, -2, -1, 5, 3);
  mark('194,230,116', glow * 0.2, -1, -2, 3, 1);
  mark('194,230,116', glow * 0.2, -1, 2, 3, 1);
  mark('72,88,57', appearance * 0.8, 0, -1);
  mark('213,245,128', glow * 0.75, -1, 0, 3);
  mark('249,255,181', glow, 0, 0);
}
