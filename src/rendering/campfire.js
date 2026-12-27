import { clamp } from '../core/config.js';
import { CAMPFIRE_TICKS } from '../simulation/campfire.js';

// 炎と音で点火・燃え尽きの変化をそろえる。細かな揺らぎは描画にだけ加える。
export function campfireStrength(world, reduced, fraction = 0) {
  if (!world.campfire) return 0;
  if (reduced) return 1;
  const age = world.tick - world.campfire.litTick + fraction;
  const t = clamp(Math.min(age * 2, CAMPFIRE_TICKS - age) / 16);
  return .48 + .52 * (t * t * (3 - 2 * t));
}
