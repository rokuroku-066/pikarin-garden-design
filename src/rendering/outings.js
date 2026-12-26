import { hashString } from '../core/random.js';
import { isSnowing } from '../simulation/seasons.js';
import { outingScene } from '../simulation/outings.js';

export function nestDecoration(world, actor) {
  if (actor?.social?.packed) return null;
  const gift = actor?.social?.decoration;
  if (!gift) return null;
  return world.outings.trips.some(t => t.id === actor.id && t.decorationId === gift.id) ? null : gift;
}

// 並ぶ方向も距離も、すれ違いを補正した後の庭の座標で測る。
export function leafUmbrellas(world, residents) {
  const result = new Map();
  if (world.weather !== 'rain' || isSnowing(world)) return result;
  const walkers = residents.filter(({ actor, figure }) => {
    if (actor.id === world.population?.birth?.childId) return false;
    return (actor.character.path.length || figure.pose?.moving) && !actor.character.carrying
      && !actor.treasures?.carrying && !actor.social?.packed && !actor.social?.seed && !actor.social?.fruit;
  }).sort((a, b) => a.actor.id - b.actor.id);
  const share = 1.5, opening = .4;
  while (walkers.length) {
    const a = walkers.shift();
    const i = walkers.findIndex(b => Math.abs(a.size - b.size) < .31 * Math.min(a.size, b.size)
      && Math.hypot(b.x - a.x, b.z - a.z) < (share + opening) * Math.min(a.size, b.size));
    if (i < 0) {
      result.set(a.actor.id, { radius: .675 * a.size });
      continue;
    }
    const [b] = walkers.splice(i, 1);
    const dx = b.x - a.x, dz = b.z - a.z, size = Math.max(a.size, b.size);
    // 二人の間が開くにつれて、手前の葉を戻しながらもう一枚を開く。
    const gap = Math.hypot(dx, dz);
    const split = Math.max(0, (gap / Math.min(a.size, b.size) - share) / opening);
    result.set(a.actor.id, {
      x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: 1.33 * size, yaw: -Math.atan2(dz, dx),
      radius: gap / 2 + .64 * size, depth: .7 * size, split,
    });
    if (split > 0) result.set(b.actor.id, { radius: .675 * b.size, opening: Math.min(1, split * 2) });
  }
  return result;
}

const idle = ['yawn', 'stretch', 'scratch', 'peek', 'sway', 'sky'];
export function characterScene(world, figure, company, options) {
  const special = outingScene(world, figure.id);
  // 風の葉や落とした実は、手持ちの宝物や直前の歩行方向から独立させる。
  if (special?.kind === 'wind' || special?.kind === 'roll') {
    const { from, to } = special;
    const facing = to.x !== from.x ? to.x > from.x ? 'right' : 'left' : to.y > from.y ? 'front' : 'back';
    return { ...special, facing, age: world.tick - special.since, willCatch: special.caught,
      caught: special.caught && special.arrived != null && !options.moving };
  }
  if (special?.arrived != null && special.kind === world.outings.guest?.kind) return special;
  if (company || options.habit || options.interaction
    || figure.approach || figure.wave || figure.parentFacing || world.treasures?.viewing || world.treasures?.carrying) return;
  if (special) return special;
  if (figure.humming) return { kind: 'hum', age: figure.humming.age };
  const c = world.character;
  if (c.action !== 'explore' || !c.target || c.carrying || c.path.length || options.moving
    || c.actionTicks < 3 || !options.visualTime || world.social?.task) return;
  const h = hashString(world.config.seed + ':' + figure.id + ':' + c.lastDecisionTick);
  if (h % 4 === 0) return;
  return { kind: idle[(h >>> 3) % idle.length], age: c.actionTicks - 3 };
}
