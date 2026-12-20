import { actorView, NEARBY_RADIUS } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { emotion } from './personality.js';
import { watchingFamilyHabit } from './family-habits.js';
import { sunbathPose } from './sunbath-pose.js';
import { SUNBATH_EXPERIENCE_GAIN } from './sunlight.js';

function ready(world, actor) {
  const { character: c, social, treasures } = actor;
  if (c.action !== 'sunbathe' || c.actionTicks <= c.moveCooldown || c.carrying || actor.travellingSeed
    || social?.response || social?.task || social?.seed || social?.fruit || social?.packed
    || treasures?.carrying || treasures?.viewing || actor.personality?.gesture) return false;
  const view = actorView(world, actor);
  return sunbathPose(view) && !emotion(view) && !watchingFamilyHabit(world, actor);
}

// 二人の体内光を時計にすると、日差しの変化で手を寄せる速さも自然に変わる。
const lift = phase => Math.sin(Math.PI * phase) ** 2;

export function familySunbaths(world) {
  const pairs = new Map();
  if (!(world.characters?.length > 1)) return pairs;
  const free = world.characters.filter(actor => ready(world, actor));
  const candidates = [];
  for (const child of free) for (const parent of free) {
    if (parent.groupId !== child.groupId || !child.parents.includes(parent.id)) continue;
    const range = distance(parent.character, child.character);
    if (range > NEARBY_RADIUS) continue;
    const together = Math.min(parent.character.actionTicks, child.character.actionTicks);
    candidates.push({ parent, child, range, together });
  }
  candidates.sort((a, b) => b.together - a.together || a.range - b.range
    || a.parent.id - b.parent.id || a.child.id - b.child.id);
  for (const { parent, child } of candidates) {
    if (pairs.has(parent.id) || pairs.has(child.id)) continue;
    const phase = (parent.character.light + child.character.light) / (2 * SUNBATH_EXPERIENCE_GAIN);
    const lag = (1 - child.traits.sociality) / 4;
    pairs.set(parent.id, { partnerId: child.id, lift: lift(phase) });
    pairs.set(child.id, { partnerId: parent.id, lift: lift(phase - lag) });
  }
  return pairs;
}
