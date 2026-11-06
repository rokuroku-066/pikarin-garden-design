import { hashString } from '../core/random.js';
import { distance, tileAt } from '../simulation/spatial.js';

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
  if (elapsed >= 160) return rest;
  const moment = elapsed % 80;
  if (moment >= 64 && moment < 72 && c.wetness >= 0.28) return { ...rest, kind: 'shake' };
  if (moment < 12 || moment >= 44) return rest;
  const turn = Math.floor(elapsed / 80);
  const start = Math.max(0, world.tick - elapsed);
  const choice = hashString(`${world.config?.seed}:shelter:${start}:${c.x}:${c.y}`) + turn;
  const candidates = nearbySubjects(world, c);
  if (!candidates.length) return { ...rest, kind: 'look', facing: ['left', 'front', 'right'][choice % 3] };
  const target = candidates[choice % candidates.length];
  const dx = target.x - c.x, dy = target.y - c.y;
  const facing = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'front' : 'back';
  return { kind: 'look', facing, subject: target.subject, target: { x: target.x, y: target.y } };
}
