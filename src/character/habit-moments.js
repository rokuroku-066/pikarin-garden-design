import { validColor } from '../simulation/flower-glow.js';
import { isWalkable } from '../simulation/spatial.js';

export function habitMomentsOf(actor) {
  return (actor.cause ? actor.habitMoments : actor.personality?.habitMoments) ?? {};
}

// 本人が覚えるまでの分だけ残す。初回の記録がない練習に光を補わない。
export function rememberPractice(world, kind, threshold) {
  const { personality: p, character: c, tick, weather } = world;
  if (p.practice[kind] === 1) {
    p.habitMoments ??= {};
    p.habitMoments[kind] = { lights: [] };
  }
  const moment = p.habitMoments?.[kind];
  if (!moment) return;
  moment.lights.push(Math.round(c.light));
  if (p.practice[kind] < threshold) return;
  Object.assign(moment, { learnedTick: tick, x: c.x, y: c.y, weather });
  if (kind === 'bow') {
    const color = world.flowers.find(f => f.id === c.inspectFlowerId)?.heritage?.color;
    if (validColor(color)) moment.color = color;
  }
}

// 最後の光と、それ以前の本人の平均を比較。同じならたねと性格で決まる調子を使う。
export function practicedDouble(moment) {
  if (!moment?.learnedTick || !Array.isArray(moment.lights)) return undefined;
  const { lights } = moment;
  const total = lights.reduce((sum, value) => sum + value, 0);
  const difference = lights.at(-1) * lights.length - total;
  return difference === 0 ? undefined : difference > 0;
}

export function learnedMoments(actor) {
  return Object.fromEntries(Object.entries(habitMomentsOf(actor)).filter(([, item]) => item.learnedTick));
}

export function validHabitMoment(world, actor, kind, item, threshold) {
  if (!Array.isArray(item?.lights)) return false;
  const { lights, learnedTick, x, y, weather, color } = item;
  if (!lights.length || lights.length > threshold || lights.some(n => !Number.isInteger(n) || n < 0 || n > 100)) return false;
  if (!actor.cause && lights.length !== actor.personality.practice?.[kind]) return false;
  if (lights.length < threshold) {
    return !actor.cause && learnedTick === undefined && x === undefined && y === undefined
      && weather === undefined && color === undefined;
  }
  if (!Number.isSafeInteger(learnedTick) || learnedTick <= actor.bornTick
    || learnedTick > (actor.deathTick ?? world.tick) || !Number.isInteger(x) || !Number.isInteger(y)
    || !isWalkable(world, x, y) || !['sunny', 'cloudy', 'rain'].includes(weather)
    || (color !== undefined && (kind !== 'bow' || !validColor(color)))) return false;
  const gesture = actor.personality?.gesture;
  return gesture?.kind !== kind || gesture.tick >= learnedTick;
}
