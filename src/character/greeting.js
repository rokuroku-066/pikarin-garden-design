import { LOOK_AROUND_TICKS } from '../core/config.js';
import { actorView, NEARBY_RADIUS } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { watchingBird } from '../simulation/birds.js';
import { watchingFamilyHabit } from './family-habits.js';
import { emotion } from './personality.js';

function ready(world, actor) {
  const { character: c, social, personality, treasures } = actor;
  if (c.action !== 'explore' || c.intent !== 'explore' || !c.target || distance(c, c.target)
    || c.actionTicks <= c.moveCooldown || c.actionTicks >= LOOK_AROUND_TICKS || c.path?.length
    || c.carrying || actor.travellingSeed || social?.task || social?.fruit || social?.seed
    || social?.packed || social?.response || treasures?.viewing
    || personality?.gesture || world.groups?.some(g => g.split?.builders.includes(actor.id))) return false;
  const view = actorView(world, actor);
  return !emotion(view) && !watchingBird(view) && !watchingFamilyHabit(world, actor);
}

// 同じ二人の休憩が重なる長さに合わせて、一度だけ手を上げて戻す。
function pose(actor, friend, elapsed, duration) {
  const difference = actor.traits.sociality - friend.traits.sociality;
  const progress = (elapsed + 0.5) / duration;
  const wave = Math.sin(Math.PI * (progress + difference * progress * (1 - progress)));
  return { partnerId: friend.id, lift: wave };
}

// 見守る子に関係なく、先にそろった組を優先する。
export function greetings(world) {
  const paired = new Map();
  if (!(world.characters?.length > 1)) return paired;
  const free = world.characters.filter(actor => ready(world, actor));
  const candidates = [];
  for (const a of free) for (const b of free) {
    if (a.id >= b.id || a.groupId !== b.groupId) continue;
    const range = distance(a.character, b.character);
    if (range > NEARBY_RADIUS) continue;
    const elapsed = Math.min(a.character.actionTicks - a.character.moveCooldown,
      b.character.actionTicks - b.character.moveCooldown) - 1;
    const duration = LOOK_AROUND_TICKS - Math.max(a.character.actionTicks, b.character.actionTicks) + elapsed;
    if (duration < LOOK_AROUND_TICKS / 3) continue;
    const family = a.parents.includes(b.id) || b.parents.includes(a.id);
    candidates.push({ a, b, elapsed, duration, range, family });
  }
  candidates.sort((x, y) => y.elapsed - x.elapsed || y.family - x.family || x.range - y.range
    || x.a.id - y.a.id || x.b.id - y.b.id);
  for (const { a, b, elapsed, duration } of candidates) {
    if (paired.has(a.id) || paired.has(b.id)) continue;
    paired.set(a.id, pose(a, b, elapsed, duration));
    paired.set(b.id, pose(b, a, elapsed, duration));
  }
  return paired;
}
