import { distance } from '../simulation/spatial.js';
import { currentDream } from './personality.js';

// 題材は眠った時に決まった一つのまま。絵と字幕で同じ入眠からの経過を読む。
const scenes = ['begin', 'lift', 'ride', 'shower', 'follow', 'stars', 'hug', 'hush'];

export function dreamScene(actionTicks = 0) {
  const elapsed = Math.max(0, actionTicks - 12);
  return scenes[Math.min(scenes.length - 1, Math.floor(elapsed / 136))];
}

// 同じ時刻の二人なら、眠り始めた時刻の差は眠っている長さの差に等しい。
export function dreamNeighbor(world) {
  if (!(world.characters?.length > 1) || !currentDream(world)) return null;
  const actor = world.actor ?? world.characters?.[0];
  const { nest } = world;
  const c = actor.character;
  if (!nest || distance(c, nest) > 1) return null;
  const nearby = world.characters.filter(other => other.id !== actor.id && other.groupId === actor.groupId
    && currentDream(other) && distance(other.character, nest) <= 1);
  nearby.sort((a, b) => distance(c, a.character) - distance(c, b.character)
    || Math.abs(c.actionTicks - a.character.actionTicks) - Math.abs(c.actionTicks - b.character.actionTicks)
    || a.id - b.id);
  return nearby[0] ?? null;
}
