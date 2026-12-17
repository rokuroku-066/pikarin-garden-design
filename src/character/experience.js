import { ENVIRONMENT_INTERVAL, TICKS_PER_DAY } from '../core/config.js';
import { recordEventAt } from '../simulation/events.js';

const PER_KIND = 6;
const RETENTION = 0.5 ** (ENVIRONMENT_INTERVAL / (TICKS_PER_DAY * 12));

/** 観測した資源量とは別に、実際に成功した場所だけを緩やかに覚える。 */
export function experienceAt(world, kind, point) {
  return world.character.experiences.find(item => item.kind === kind
    && item.x === point.x && item.y === point.y);
}

export function fadeExperiences(world) {
  if (world.tick % ENVIRONMENT_INTERVAL !== 0) return;
  world.character.experiences = world.character.experiences.filter(item => {
    item.strength *= RETENTION;
    return item.strength >= 0.03;
  });
}

export function rememberSuccess(world, kind, point) {
  const items = world.character.experiences;
  let item = experienceAt(world, kind, point);
  if (!item) {
    const sameKind = items.filter(entry => entry.kind === kind);
    if (sameKind.length >= PER_KIND) {
      const weakest = sameKind.sort((a, b) => a.strength - b.strength || a.lastUsed - b.lastUsed)[0];
      items.splice(items.indexOf(weakest), 1);
    }
    item = { kind, x: point.x, y: point.y, strength: 0, successes: 0,
      lastUsed: world.tick, announced: false };
    items.push(item);
  }
  item.strength += (1 - item.strength) * 0.24;
  item.successes += 1;
  item.lastUsed = world.tick;
  if (!item.announced && item.successes >= 4 && item.strength >= 0.6) {
    item.announced = true;
    recordEventAt(world, 'familiar-place', `この場所で${item.successes}回、${kind === 'forage'
      ? '実を採った' : 'ひかりを蓄えた'}（${point.x + 1}, ${point.y + 1}）。`, point, kind === 'forage' ? { treeId: point.id } : {});
  }
}

export function rememberFailure(world, kind, point) {
  const item = experienceAt(world, kind, point);
  if (item) item.strength *= 0.45;
}

export function familiarity(world, kind, point) {
  return experienceAt(world, kind, point)?.strength ?? 0;
}
