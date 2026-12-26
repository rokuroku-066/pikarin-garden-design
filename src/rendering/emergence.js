import { seedDrift } from '../simulation/dispersal.js';
import { clamp, ENVIRONMENT_INTERVAL } from '../core/config.js';

// 環境更新時に風や着地点が変わったら、直前の軌道の終点から新しい軌道へつなぐ。
// 全景写真は保存されている位置で描き、表示中の庭の軌道を更新しない。
export function createSeedMotion() {
  const paths = new WeakMap();
  return (world, seed, time, fraction = 0) => {
    if (!time) return seed;
    const interval = Math.floor(world.tick / ENVIRONMENT_INTERVAL);
    let path = paths.get(seed);
    if (path?.interval !== interval) {
      const previous = path?.interval === interval - 1 && path.flight ? path : null;
      if (!seed.flight && !previous) return seed;
      const { dx, dy } = seed.flight ? seedDrift(world, seed) : { dx: 0, dy: 0 };
      path = { interval, dx, dy, endX: seed.x + dx, endY: seed.y + dy, flight: seed.flight,
        offsetX: previous ? previous.endX - seed.x : 0, offsetY: previous ? previous.endY - seed.y : 0,
        lift: previous ? previous.flight - ENVIRONMENT_INTERVAL - seed.flight : 0 };
      paths.set(seed, path);
    }
    const age = world.tick % ENVIRONMENT_INTERVAL + fraction;
    const progress = age / ENVIRONMENT_INTERVAL;
    const remaining = clamp(1 - age / 6);
    return { x: seed.x + path.dx * progress + path.offsetX * remaining,
      y: seed.y + path.dy * progress + path.offsetY * remaining,
      flight: Math.max(0, seed.flight - age) + path.lift * remaining };
  };
}
