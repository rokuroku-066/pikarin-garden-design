import { TICKS_PER_DAY } from '../core/config.js';
import { ADULT_AGE, ELDER_AGE } from '../simulation/actors.js';
import { distance, isWalkable } from '../simulation/spatial.js';

export const BIRTH_TICKS = 12;
export const WATCH_TICKS = 20;
export const birthAction = action => action === 'giveBirth' || action === 'watchNewborn';
export const sleepOrBirth = c => c.action === 'sleep' || birthAction(c.action);

// 出産は一組の共同作業。ふたりの手元と子の光、字幕は同じ時計を使う。
export function birthScene(world, actorId) {
  const birth = world.population?.birth;
  if (!birth) return null;
  const { parents, childId, spot, started } = birth;
  const child = childId !== null && childId === actorId;
  if (!child && !parents.includes(actorId)) return null;
  const watching = childId !== null;
  return { kind: child ? 'newborn' : watching ? 'watchNewborn' : 'giveBirth',
    parents, childId, spot, elapsed: world.tick - started - (watching ? BIRTH_TICKS : 0),
    duration: watching ? WATCH_TICKS : BIRTH_TICKS };
}

export function validBirth(world) {
  const { birth, lastAddition, nextId } = world.population;
  const active = world.characters.filter(({ character: c }) => birthAction(c.action) || birthAction(c.intent));
  if (birth === undefined) return !active.length;
  if (!birth || active.length !== 2) return false;
  const { parents, started, spot, childId, sleepTicks } = birth;
  if (!Number.isSafeInteger(started) || started < 0 || started > world.tick
    || (started + BIRTH_TICKS) % TICKS_PER_DAY !== 0
    || !Array.isArray(parents) || parents.length !== 2 || parents[0] === parents[1]
    || !Array.isArray(sleepTicks) || sleepTicks.length !== 2
    || sleepTicks.some(n => n !== null && (!Number.isSafeInteger(n) || n < 0 || n > started))
    || !Number.isInteger(spot?.x) || !Number.isInteger(spot.y) || !isWalkable(world, spot.x, spot.y)) return false;
  const due = started + BIRTH_TICKS;
  for (const actor of active) {
    const scene = birthScene(world, actor.id), c = actor.character;
    const age = actor.ageTicks + due - world.tick;
    if (age < ADULT_AGE || age >= ELDER_AGE
      || !scene || scene.kind !== c.action || c.action !== c.intent || c.carrying || c.path.length
      || scene.elapsed < 0 || scene.elapsed >= scene.duration || c.actionTicks !== scene.elapsed
      || c.lastDecisionTick !== world.tick - scene.elapsed || !c.target || distance(c, c.target)) return false;
  }
  const first = active.find(a => a.id === parents[0]);
  const nest = world.nests.find(n => n.id === first?.groupId);
  if (!nest || distance(nest, spot) > 1 || distance(first.character, nest) > 4
    || distance(active[0].character, active[1].character) > 4) return false;
  if (childId === null) return due - lastAddition >= TICKS_PER_DAY && active.every(a => a.restUntil <= due);
  const child = world.characters.find(a => a.id === childId);
  return childId === nextId - 1 && lastAddition === due && child?.bornTick === due
    && child.ageTicks === world.tick - due && child.groupId === first.groupId
    && parents.every((id, i) => child.parents[i] === id)
    && active.every(a => a.restUntil === due + 2 * TICKS_PER_DAY);
}
