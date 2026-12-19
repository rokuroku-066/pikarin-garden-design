import { hashString } from '../core/random.js';
import { NEARBY_RADIUS } from '../simulation/actors.js';
import { distance, isWalkable } from '../simulation/spatial.js';
import { habitMomentsOf, practicedDouble, validHabitMoment } from './habit-moments.js';

const habits = {
  hop: ['飛び石の最後に、ぴょん', '飛び石の最後に、高くぴょーん'],
  fruit: ['食べる前に実をじっと見つめる', '食べる前に実を二度持ち上げる'],
  pillow: ['眠る前に枕をぽん', '眠る前に枕をぽんぽん'],
  bow: ['お花にぺこりとごあいさつ', 'お花に二度おじぎ'],
};
export const HABIT_KINDS = Object.freeze(Object.keys(habits));

export function familyHabitsOf(actor) {
  return (actor.cause ? actor.familyHabits : actor.personality?.familyHabits) ?? {};
}

// 覚えるまでの経験回数と、光の記録がないときの動き方。
export function baseHabitStyle(world, actor, kind) {
  const identity = [world.config.seed, world.config.personality, kind];
  if (actor && actor.origin !== 'founder') identity.push(actor.id);
  const hash = hashString(JSON.stringify(identity));
  const double = Boolean(hash >>> 31);
  return { double, label: habits[kind][Number(double)], threshold: 2 + (hash & 0x7fffffff) % 3 };
}

export function habitStyleFor(world, actor, kind) {
  const style = baseHabitStyle(world, actor, kind);
  if (!actor) return style;
  const seen = familyHabitsOf(actor)[kind];
  const double = seen?.learnedTick ? seen.double : practicedDouble(habitMomentsOf(actor)[kind]);
  if (double === undefined) return style;
  return { ...style, double, label: habits[kind][Number(double)] };
}

// 全員の移動・しぐさが確定した後、始まった瞬間だけを見る。親もこのtickに習得した場合がある。
export function observeFamilyHabits(world) {
  const { characters, tick } = world;
  if (characters.length < 2 || !characters.some(a => a.personality.gesture?.tick === tick)) return;
  for (const child of characters) {
    if (!child.parents.length || child.character.action === 'sleep') continue;
    const models = characters.filter(a => a.personality.gesture?.tick === tick && child.parents.includes(a.id)
      && distance(child.character, a.character) <= NEARBY_RADIUS);
    models.sort((a, b) => distance(child.character, a.character) - distance(child.character, b.character) || a.id - b.id);
    for (const parent of models) {
      const { kind, double } = parent.personality.gesture;
      const p = child.personality;
      if (p.familyHabits?.[kind] || p.practice[kind] >= baseHabitStyle(world, child, kind).threshold) continue;
      const { x, y } = parent.character;
      p.familyHabits ??= {};
      p.familyHabits[kind] = { parentId: parent.id, double, seenTick: tick, x, y };
    }
  }
}

export function learnedFamilyHabits(actor) {
  return Object.fromEntries(Object.entries(familyHabitsOf(actor)).filter(([, entry]) => entry.learnedTick));
}

// 初めて見たときの親のしぐさが続いている間だけ。後から同じ動きをしても反応しない。
export function watchingFamilyHabit(world, focus) {
  if (!focus || !world.characters || world.characters.length < 2) return null;
  for (const parent of world.characters) {
    const gesture = parent.personality?.gesture;
    if (!gesture || (parent !== focus && !focus.parents?.includes(parent.id))) continue;
    for (const child of world.characters) {
      if (parent !== focus && child !== focus) continue;
      const seen = child.personality?.familyHabits?.[gesture.kind];
      if (seen?.parentId === parent.id && seen.seenTick === gesture.tick && !seen.learnedTick
        && child.character.action !== 'sleep' && distance(child.character, parent.character) <= NEARBY_RADIUS) {
        return { parent, child, kind: gesture.kind };
      }
    }
  }
  return null;
}

export function validFamilyHabits(world, actor, all) {
  const moments = actor.cause ? actor.habitMoments : actor.personality?.habitMoments;
  if (moments !== undefined) {
    if (!moments || typeof moments !== 'object' || Array.isArray(moments) || !Object.keys(moments).length) return false;
    for (const [kind, item] of Object.entries(moments)) {
      if (!HABIT_KINDS.includes(kind) || !validHabitMoment(world, actor, kind, item, baseHabitStyle(world, actor, kind).threshold)) return false;
      const seen = familyHabitsOf(actor)[kind];
      if (seen && seen.learnedTick !== item.learnedTick) return false;
    }
  }
  const saved = actor.cause ? actor.familyHabits : actor.personality?.familyHabits;
  if (saved === undefined) return true;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved) || !Object.keys(saved).length) return false;
  for (const [kind, entry] of Object.entries(saved)) {
    if (!HABIT_KINDS.includes(kind) || !entry || !actor.parents.includes(entry.parentId)) return false;
    const { parentId, double, x, y, seenTick, learnedTick } = entry;
    const parent = all.get(parentId);
    if (!parent || !Number.isSafeInteger(seenTick) || seenTick <= actor.bornTick
      || seenTick > (actor.deathTick ?? world.tick) || seenTick > (parent.deathTick ?? world.tick)
      || !Number.isInteger(x) || !Number.isInteger(y) || !isWalkable(world, x, y)) return false;
    const style = habitStyleFor(world, parent, kind);
    const source = familyHabitsOf(parent)[kind] ?? habitMomentsOf(parent)[kind];
    if (double !== style.double) return false;
    if (source && (source.learnedTick === undefined || source.learnedTick > seenTick)) return false;
    if (!parent.cause && parent.personality?.practice?.[kind] !== style.threshold) return false;

    const learned = learnedTick !== undefined;
    if (learned && (!Number.isSafeInteger(learnedTick) || learnedTick <= seenTick
      || learnedTick > (actor.deathTick ?? world.tick))) return false;
    if (actor.cause) {
      if (!learned) return false;
      continue;
    }
    const { practice, gesture } = actor.personality;
    const { threshold } = baseHabitStyle(world, actor, kind);
    if (learned !== (practice?.[kind] === threshold)) return false;
    if (gesture?.kind === kind && (!learned || gesture.tick < learnedTick)) return false;
  }
  return true;
}
