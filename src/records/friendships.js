import { TICKS_PER_DAY } from '../core/config.js';
import { bestFriend } from '../simulation/friends.js';

// meet は同じ群れの起きたふたりを20 tickごとに調べる。連続していた時間は記録されない。
export const minutesTogether = times => Math.round(times * 20 * 1440 / TICKS_PER_DAY);
export const garlandSize = times => Math.min(15, Math.floor(minutesTogether(times) / 180));

export function friendsOf(world, actor) {
  if (world.simulationVersion < 57 || !actor) return [];
  const best = bestFriend(world, actor.id);
  const pairs = [];
  for (const { a, b, times, seen } of world.friends.links) {
    if (a !== actor.id && b !== actor.id) continue;
    const id = actor.id === a ? b : a;
    const other = world.characters.find(item => item.id === id);
    if (!other) continue;
    const chosen = best === id;
    const chooses = bestFriend(world, id) === actor.id;
    pairs.push({ actor: other, times, seen, chosen, chooses, mutual: chosen && chooses,
      together: actor.groupId === other.groupId });
  }
  return pairs.sort((a, b) => b.chosen - a.chosen || b.together - a.together
    || b.times - a.times || b.seen - a.seen || a.actor.id - b.actor.id);
}
