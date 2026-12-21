import { TICKS_PER_DAY } from '../core/config.js';
import { friendsOf, garlandSize } from '../records/friendships.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { friendshipColors, paintFriendship } from '../rendering/friendship.js';

// カメラがいま追っている子にだけ添える。話題の選択や視点の切り替えには参加しない。
export function watchGarland(world, tour, shot) {
  const last = tour.garland;
  const continuing = last && world.tick - last.seen < 20 && tour.shot?.story === 'garland' && last.id === shot.key;
  if (!continuing && (world.tick % 20 >= 5 || last && world.tick - last.started < TICKS_PER_DAY / 4)) return;
  if (world.simulationVersion < 57 || shot.point || shot.caption || shot.story || shot.score > 2) return;
  const actor = world.characters.find(a => a.id === shot.key);
  if (!actor || actor.social.response || actor.treasures?.viewing || actor.personality?.gesture
    || !['explore', 'rest', 'shelter', 'sunbathe'].includes(actor.character.action)) return;
  const pair = friendsOf(world, actor).find(p => continuing ? p.actor.id === last.other && p.seen === last.seen
    : world.tick - p.seen < 5 && garlandSize(p.times) > garlandSize(p.times - 1));
  if (!pair) return;
  if (!continuing) tour.garland = { id: actor.id, other: pair.actor.id, seen: pair.seen, started: world.tick };
  shot.story = 'garland';
}

export function garlandPicture(world, actor, moment) {
  if (!actor || moment?.id !== actor.id || world.tick - moment.seen >= 20) return;
  const pair = friendsOf(world, actor).find(p => p.actor.id === moment.other && p.seen === moment.seen);
  if (!pair) return;
  const flowers = garlandSize(pair.times);
  const when = { config: world.config, tick: pair.seen };
  const sky = { phase: dayInfo(when).phase, index: seasonInfo(when).index };
  return { label: actor.id + '号と' + pair.actor.id + '号　' + flowers + '輪目',
    paint: canvas => paintFriendship(canvas, actor, pair, sky, flowers, friendshipColors(actor, pair)) };
}
