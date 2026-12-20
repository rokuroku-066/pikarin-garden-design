import { LOOK_AROUND_TICKS, TICKS_PER_DAY } from '../core/config.js';
import { actorView, NEARBY_RADIUS, stageOf } from '../simulation/actors.js';
import { watchingBird } from '../simulation/birds.js';
import { distance } from '../simulation/spatial.js';
import { watchingFamilyHabit } from './family-habits.js';
import { emotion } from './personality.js';

// 「探索」には追う相手の記録がない。今の親の位置と、最後の一歩の前後だけを照合する。
export function parentApproach(world, child, pose) {
  if (!child?.parents?.length || stageOf(child) !== 'baby') return null;
  const { character: c, social, personality, treasures } = child;
  if (c.intent !== 'explore' || !c.target || c.carrying || child.travellingSeed
    || social?.task || social?.fruit || social?.seed || social?.packed || social?.response
    || treasures?.carrying || treasures?.viewing || personality?.gesture) return null;
  const view = actorView(world, child);
  if (emotion(view) || watchingBird(view) || watchingFamilyHabit(world, child)) return null;

  const walking = c.path.length > 0;
  if (walking) {
    if (c.action !== 'walk' || distance(c.path.at(-1), c.target)) return null;
  } else {
    // 足踏みなら、着いた時刻と行き先を選んだ時刻が同じになる。
    if (c.action !== 'explore' || distance(c, c.target) || c.actionTicks >= LOOK_AROUND_TICKS
      || world.tick - c.actionTicks <= c.lastDecisionTick) return null;
  }
  const from = walking ? c.path.at(-2) ?? c : { x: c.previousX, y: c.previousY };
  if (distance(from, c.target) !== 1) return null;
  let parent;
  for (const other of world.characters) {
    if (other.groupId !== child.groupId || !child.parents.includes(other.id)) continue;
    const p = other.character;
    if (p.action === 'sleep' || p.path.length || p.actionTicks <= p.moveCooldown
      || distance(c, p) > NEARBY_RADIUS) continue;
    const gap = distance(c.target, p);
    if (gap > 1 || distance(from, p) <= gap) continue;
    if (!parent || gap < parent.gap || gap === parent.gap && other.id < parent.partnerId) {
      parent = { partnerId: other.id, gap };
    }
  }
  if (!parent) return null;

  const elapsed = c.actionTicks - c.moveCooldown - 1;
  if (walking || pose?.moving || elapsed < 0) {
    const stride = pose?.moving ? Math.min(1, distance(pose, c)) : 0;
    const height = 6 - 3 * child.ageTicks / TICKS_PER_DAY;
    return { partnerId: parent.partnerId, bounce: Math.round(height * Math.sin(Math.PI * stride)) };
  }
  const progress = (elapsed + 0.5) / (LOOK_AROUND_TICKS - c.moveCooldown - 1);
  const phase = progress + (child.traits.sociality - 0.5) * progress * (1 - progress);
  return { partnerId: parent.partnerId, lift: Math.sin(Math.PI * phase) };
}
