import { hashString } from '../core/random.js';
import { isSnowing } from '../simulation/seasons.js';
import { outingScene } from '../simulation/outings.js';

export function nestDecoration(world, actor) {
  if (actor?.social?.packed) return null;
  const gift = actor?.social?.decoration;
  if (!gift) return null;
  return world.outings.trips.some(t => t.id === actor.id && t.decorationId === gift.id) ? null : gift;
}

// 相合い傘はすれ違いを補正した後の頭の高さと横幅で組を決める。
export function leafUmbrellas(world, figures) {
  const result = new Map();
  if (world.weather !== 'rain' || isSnowing(world)) return result;
  const walkers = figures.filter(f => {
    if (f.id === world.population?.birth?.childId) return false;
    const actor = world.characters.find(a => a.id === f.id);
    return actor && (actor.character.path.length || f.pose?.moving) && !actor.character.carrying
      && !actor.treasures?.carrying && !actor.social?.packed && !actor.social?.seed && !actor.social?.fruit;
  }).sort((a, b) => a.id - b.id);
  const top = f => f.point.y - f.scale * 40;
  while (walkers.length) {
    const a = walkers.shift();
    const i = walkers.findIndex(b => Math.abs(a.point.x - b.point.x) <= 52
      && Math.abs(top(a) - top(b)) < 12 && Math.abs(a.point.y - b.point.y) < 16);
    const b = i < 0 ? a : walkers.splice(i, 1)[0];
    const shift = (b.point.x - a.point.x) / 2;
    const umbrella = { shift: shift / a.scale, rise: Math.min(0, top(b) - top(a)) / a.scale,
      radius: Math.ceil((Math.abs(shift) + Math.max(a.scale, b.scale) * 27) / a.scale) };
    result.set(a.id, umbrella);
  }
  return result;
}

const idle = ['yawn', 'stretch', 'scratch', 'peek', 'sway', 'sky'];
export function characterScene(world, figure, company, options) {
  if (company || options.habit || options.interaction
    || figure.approach || figure.wave || figure.parentFacing || world.treasures?.viewing || world.treasures?.carrying) return;
  const special = outingScene(world, figure.id);
  if (special) return special;
  if (figure.humming) return { kind: 'hum', age: figure.humming.age };
  const c = world.character;
  if (c.action !== 'explore' || !c.target || c.carrying || c.path.length || options.moving
    || c.actionTicks < 3 || !options.visualTime || world.social?.task) return;
  const h = hashString(world.config.seed + ':' + figure.id + ':' + c.lastDecisionTick);
  if (h % 4 === 0) return;
  return { kind: idle[(h >>> 3) % idle.length], age: c.actionTicks - 3 };
}
