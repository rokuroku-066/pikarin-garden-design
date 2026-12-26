import { seedDrift } from '../simulation/dispersal.js';
import { ENVIRONMENT_INTERVAL } from '../core/config.js';

// 風向が変わるまでは、環境更新までの一歩を少しずつ見せる。奥行きにも同じ位置を使う。
export function flyingSeedPosition(world, seed, time) {
  const fraction = time ? world.tick % ENVIRONMENT_INTERVAL / ENVIRONMENT_INTERVAL : 0;
  if (!fraction) return seed;
  const { dx, dy } = seedDrift(world, seed);
  return { ...seed, x: seed.x + dx * fraction, y: seed.y + dy * fraction };
}
