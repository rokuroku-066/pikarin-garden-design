import { watchingFamilyHabit } from '../character/family-habits.js';
import { favoriteFlower } from '../character/flower-memory.js';
import { emotion } from '../character/personality.js';
import { shelterPose } from '../character/shelter-pose.js';
import { garlandSize } from '../records/friendships.js';
import { actorView, NEARBY_RADIUS } from '../simulation/actors.js';
import { bestFriend, friendScene } from '../simulation/friends.js';
import { outingScene } from '../simulation/outings.js';
import { distance } from '../simulation/spatial.js';
import { paintPixels } from './pixels.js';

function ready(world, actor, figure, flowers) {
  const { character: c, personality, social, treasures } = actor;
  if (figure.wave || figure.familySunbath || figure.approach || flowers?.has(actor.id)
    || c.carrying || personality.gesture || treasures.carrying || treasures.viewing
    || social.response || social.fruit || social.packed || social.seed || social.task) return false;
  if (c.action === 'walk' ? c.intent !== 'explore' : !['explore', 'inspect', 'sunbathe', 'shelter'].includes(c.action)) return false;
  if (world.weather === 'rain' && (figure.pose?.moving || c.path.length)) return false;
  const view = actorView(world, actor);
  return !emotion(view) && shelterPose(view)?.kind !== 'shake' && !friendScene(world, actor.id)
    && !outingScene(world, actor.id) && !watchingFamilyHabit(world, actor);
}

// 20 tickごとの同席記録を拍に使う。相手や歌い出しは見守る子を替えても同じ。
export function placeHumming(world, figures, flowers) {
  if (!world.friends?.links?.length) return;
  const pairs = [];
  for (const link of world.friends.links) {
    const age = world.tick - link.seen;
    if (age < 0 || age >= 20 || link.times % 3) continue;
    const a = world.characters.find(person => person.id === link.a);
    const b = world.characters.find(person => person.id === link.b);
    if (!a || !b || a.groupId !== b.groupId || distance(a.character, b.character) > NEARBY_RADIUS) continue;
    const first = bestFriend(world, a.id) === b.id;
    const second = bestFriend(world, b.id) === a.id;
    if (!first && !second) continue;
    const mutual = first && second;
    if (!mutual && age >= 10) continue;
    const lead = mutual ? link.times % 6 !== 0 : first;
    pairs.push({ a, b, times: link.times, age, mutual, lead });
  }
  if (!pairs.length) return;
  pairs.sort((p, q) => q.mutual - p.mutual || q.times - p.times || p.a.id - q.a.id || p.b.id - q.b.id);
  const busy = new Set();
  for (const { a, b, times, age, mutual, lead } of pairs) {
    if (busy.has(a) || busy.has(b)) continue;
    const fa = figures.find(f => f.id === a.id), fb = figures.find(f => f.id === b.id);
    if (!ready(world, a, fa, flowers) || !ready(world, b, fb, flowers)) continue;
    busy.add(a);
    busy.add(b);
    const overlap = mutual ? Math.min(6, garlandSize(times)) : 0;
    const first = lead ? fa : fb, second = lead ? fb : fa;
    const one = favoriteFlower(lead ? a : b)?.color ?? '#fffdf5';
    const two = favoriteFlower(lead ? b : a)?.color ?? '#fffdf5';
    const call = age < 10 + overlap, answer = mutual && age >= 10 - overlap;
    const duet = call && answer && overlap >= 2;
    if (call) first.humming = { age, color: one, flag: answer ? two : one, partnerId: second.id, duet };
    if (answer) second.humming = { age: age - (10 - overlap), color: two, flag: call ? one : two,
      partnerId: first.id, duet };
  }
}

const note = [
  '    ##    ',
  '    #f##  ',
  '    #fff# ',
  '    #f#ff#',
  '    #c### ',
  '    #c#   ',
  '  ###c#   ',
  ' #wwcc#   ',
  '#wcccc#   ',
  '#cccc#    ',
  ' ####     ',
];

// 上昇する範囲まで先に確保し、途中で急に左右へ移らないようにする。
export function drawHumming(ctx, figures, time) {
  const singers = figures.filter(f => f.humming);
  if (!singers.length) return;
  const occupied = figures.map(f => f.bounds);
  ctx.save();
  for (const { bounds, humming } of singers.sort((a, b) => a.id - b.id)) {
    const center = Math.round(bounds.left + bounds.width / 2);
    const side = Math.ceil(bounds.width / 2) + 7;
    const top = Math.floor(bounds.top);
    for (const [offset, base] of [[0, top - 12], [-12, top - 12], [12, top - 12],
      [side, top + 3], [-side, top + 3]]) {
      const x = center + offset - 5;
      if (x < 0 || x + 10 > ctx.canvas.width || base < 7) continue;
      if (occupied.some(box => box.left < x + 10 && box.left + box.width > x
        && box.top < base + 11 && box.top + box.height > base - 7)) continue;
      occupied.push({ left: x, top: base - 7, width: 10, height: 18 });
      const y = base - (time ? Math.min(7, Math.floor(humming.age * .8)) : 3);
      paintPixels(ctx, note, { '#': '#573446', w: '#fffde7', c: humming.color, f: humming.flag }, x, y);
      break;
    }
  }
  ctx.restore();
}
