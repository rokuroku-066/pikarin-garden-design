import { hashString } from '../core/random.js';
import { actorView } from '../simulation/actors.js';
import { watchingBird } from '../simulation/birds.js';
import { distance, tileAt } from '../simulation/spatial.js';

const CYCLE = 80, LOOK_END = 44, SHAKE_START = 64, SHAKE_END = 72;

function nearbySubjects(world, character) {
  const nearest = new Map();
  const offer = (subject, point) => {
    const range = distance(character, point);
    if (range === 0 || range > 4) return;
    const dx = point.x - character.x, dy = point.y - character.y;
    // 44px本体の外へ中心が出やすい側。遮蔽の厳密な画素判定ではない。
    const visibleSide = dy >= (subject === 'water' || subject === 'puddle' ? 1 : 2) || Math.abs(dx) >= 3;
    const previous = nearest.get(subject);
    if (!previous || (visibleSide && !previous.visibleSide)
      || (visibleSide === previous.visibleSide && (range < previous.range
        || (range === previous.range && (point.y < previous.y || (point.y === previous.y && point.x < previous.x)))))) {
      nearest.set(subject, { subject, x: point.x, y: point.y, range, visibleSide });
    }
  };
  for (const flower of world.flowers ?? []) {
    if (flower.vitality >= 0.2 && ['bud', 'bloom'].includes(flower.phase)) offer('flower', flower);
  }
  for (const bush of world.bushes ?? []) {
    if (bush.vitality >= 0.2 && bush.growth >= 0.45 && ['bud', 'bloom'].includes(bush.phase)) offer('bush', bush);
  }
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 4) continue;
      const point = { x: character.x + dx, y: character.y + dy };
      const tile = tileAt(world, point.x, point.y);
      if (tile?.terrain === 'water') offer('water', point);
      else if (tile?.puddle >= 0.12) offer('puddle', point);
    }
  }
  return ['flower', 'bush', 'water', 'puddle'].flatMap(kind => nearest.has(kind) ? [nearest.get(kind)] : []);
}

/** 雨宿りの見た目だけを導く。行動・向き・乱数・統計・濡れは変更しない。 */
export function shelterPose(world) {
  const c = world?.character;
  if (world?.weather !== 'rain' || c?.action !== 'shelter' || c.intent !== 'shelter'
    || c.path?.length || !c.target || distance(c, c.target) !== 0) return null;
  const elapsed = Math.max(0, Math.floor(c.actionTicks));
  const rest = { kind: 'rest', facing: c.facing, subject: null, target: null };
  if (elapsed >= 2 * CYCLE) return rest;
  const moment = elapsed % CYCLE;
  if (moment >= SHAKE_START && moment < SHAKE_END && c.wetness >= 0.28) return { ...rest, kind: 'shake' };
  if (moment < 12 || moment >= LOOK_END) return rest;
  const turn = Math.floor(elapsed / CYCLE);
  const start = Math.max(0, world.tick - elapsed);
  const choice = hashString(`${world.config?.seed}:shelter:${start}:${c.x}:${c.y}`) + turn;
  const candidates = nearbySubjects(world, c);
  if (!candidates.length) return { ...rest, kind: 'look', facing: ['left', 'front', 'right'][choice % 3] };
  const target = candidates[choice % candidates.length];
  const dx = target.x - c.x, dy = target.y - c.y;
  const facing = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'front' : 'back';
  return { kind: 'look', facing, subject: target.subject, target: { x: target.x, y: target.y } };
}

function canRecall(world, actor) {
  const { character: c, social, personality, treasures } = actor;
  const moment = c.actionTicks % CYCLE;
  if (!personality?.flowerVisits?.length || c.actionTicks >= 2 * CYCLE
    || moment < LOOK_END || moment >= SHAKE_START || c.carrying || personality.gesture
    || treasures?.viewing || treasures?.carrying || social?.response || social?.fruit || social?.packed || social?.seed) return false;
  const view = actorView(world, actor);
  return shelterPose(view)?.kind === 'rest' && !watchingBird(view);
}

// 二人が見回しを終えてから身震いできる時刻まで。短いすれ違いで字幕を点滅させない。
export function sharedFlowers(world) {
  const paired = new Map();
  if (world.weather !== 'rain' || !(world.characters?.length > 1)) return paired;
  const ready = world.characters.filter(actor => canRecall(world, actor));
  const choices = [];
  for (const a of ready) for (const b of ready) {
    if (a.id >= b.id) continue;
    const range = distance(a.character, b.character);
    const gap = Math.abs(a.character.actionTicks % CYCLE - b.character.actionTicks % CYCLE);
    if (range > 1 || SHAKE_START - LOOK_END - gap < SHAKE_END - SHAKE_START) continue;
    for (const flower of a.personality.flowerVisits) {
      const other = b.personality.flowerVisits.find(v => v.id === flower.id);
      if (!other || other.x !== flower.x || other.y !== flower.y || other.color !== flower.color) continue;
      choices.push({ a, b, flower, range, visits: Math.min(flower.visits, other.visits),
        recent: Math.min(flower.lastTick, other.lastTick) });
    }
  }
  // 先に群れ全体で組を決める。見守る子を切り替えても、相手も花も変わらない。
  choices.sort((x, y) => x.range - y.range || y.visits - x.visits || y.recent - x.recent
    || x.a.id - y.a.id || x.b.id - y.b.id || x.flower.id - y.flower.id);
  for (const { a, b, flower } of choices) {
    if (paired.has(a.id) || paired.has(b.id)) continue;
    paired.set(a.id, { partnerId: b.id, id: flower.id, color: flower.color });
    paired.set(b.id, { partnerId: a.id, id: flower.id, color: flower.color });
  }
  return paired;
}

export function sharedFlower(world) {
  return sharedFlowers(world).get((world.actor ?? world.characters?.[0])?.id) ?? null;
}
