import { ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { ADULT_AGE, ELDER_AGE } from '../simulation/actors.js';
import { distance, isWalkable } from '../simulation/spatial.js';

export const BIRTH_TICKS = 12;
export const WATCH_TICKS = 20;
export const birthAction = action => action === 'giveBirth' || action === 'watchNewborn';
export const sleepOrBirth = c => c.action === 'sleep' || birthAction(c.action);

// その日の最初の機会をずらし、以後は休養明けやふたりが近づく機会を環境更新ごとに見る。
export function birthOpportunity(world, due) {
  const hour = TICKS_PER_DAY / 24;
  const time = due % TICKS_PER_DAY;
  if (!time || time > 13 * hour || time % ENVIRONMENT_INTERVAL) return false;
  const day = Math.floor(due / TICKS_PER_DAY);
  const slot = hashString(`${world.config.seed}:birth:${day}`) % (hour / ENVIRONMENT_INTERVAL);
  return time >= (slot + 1) * ENVIRONMENT_INTERVAL;
}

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
  const due = started + BIRTH_TICKS;
  if (!Number.isSafeInteger(started) || started < 0 || started > world.tick
    // 朝6時の誕生を保存済みなら、そのまま光集めや見守りを続ける。
    || (due % TICKS_PER_DAY !== 0 && !birthOpportunity(world, due))
    || !Array.isArray(parents) || parents.length !== 2 || parents[0] === parents[1]
    || !Array.isArray(sleepTicks) || sleepTicks.length !== 2
    || sleepTicks.some(n => n !== null && (!Number.isSafeInteger(n) || n < 0 || n > started))
    || !Number.isInteger(spot?.x) || !Number.isInteger(spot.y) || !isWalkable(world, spot.x, spot.y)) return false;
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
