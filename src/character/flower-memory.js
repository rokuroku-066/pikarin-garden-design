import { MAX_EXPERIENCES } from '../core/config.js';
import { watchingBird } from '../simulation/birds.js';
import { recordEvent } from '../simulation/events.js';
import { validColor, validStrength } from '../simulation/flower-glow.js';
import { traitValue } from '../simulation/heritage.js';
import { isWalkable } from '../simulation/spatial.js';
import { dayInfo } from '../simulation/time.js';

// 体や背中で小花を覆わない地点。普段の観察と散歩で同じ足場を使う。
export function flowerViewingPoints(flower) {
  return [{ x: flower.x, y: flower.y - 1 }, { x: flower.x - 3, y: flower.y },
    { x: flower.x + 3, y: flower.y }];
}

export function favoriteFlower(actor) {
  if (actor.cause) return actor.favoriteFlower ?? null;
  return actor.personality.flowerVisits?.reduce((best, visit) =>
    !best || visit.visits >= best.visits ? visit : best, null) ?? null;
}

export function rememberFlower(world, flower) {
  const { personality: p, tick } = world;
  const color = flower.heritage?.color;
  if (flower.phase !== 'bloom' || !color) return;
  const list = p.flowerVisits ??= [];
  const index = list.findIndex(item => item.id === flower.id);
  const previous = index < 0 ? null : list.splice(index, 1)[0];
  const visits = (previous?.visits ?? 0) + 1;
  const { id, x, y } = flower;
  list.push({ id, x, y, color, firstTick: previous?.firstTick ?? tick, lastTick: tick, visits });
  if (list.length > MAX_EXPERIENCES) list.shift();
  // 花房の大きさが同じでも、再会するほど光が満ちる。
  p.flowerGlow = 1 - ((1 - traitValue(flower, 'flowerCluster')) / 2) ** visits;
  p.flowerDreamColor = color;
  if (previous && dayInfo({ tick: previous.lastTick }).day < dayInfo(world).day) {
    recordEvent(world, 'flower-reunion', 'また会えたね。この花を眺めるのは' + visits + '回目。',
      { x, y, flowerId: id, color });
  }
}

export function currentVisit(world) {
  const visit = world.personality?.flowerVisits?.at(-1);
  const c = world.character;
  if (!visit || c.actionTicks < 3 || world.tick - visit.lastTick !== c.actionTicks - 3) return null;
  if ((c.action === 'inspect' && c.inspectKind === 'flower' && c.inspectFlowerId === visit.id)
    || (c.action === 'social' && world.social.task?.kind === 'stroll' && !watchingBird(world))) {
    return world.flowers.some(f => f.id === visit.id && f.phase === 'bloom') ? visit : null;
  }
  return null;
}

export function validVisit(world, actor, visit) {
  if (!Number.isSafeInteger(visit?.id) || visit.id < 0 || visit.id >= world.nextFlowerId) return false;
  const plant = world.flowers.find(f => f.id === visit.id);
  return (!plant || (plant.x === visit.x && plant.y === visit.y && plant.heritage?.color === visit.color))
    && Number.isInteger(visit.x) && Number.isInteger(visit.y) && isWalkable(world, visit.x, visit.y)
    && validColor(visit.color) && Number.isSafeInteger(visit.firstTick) && visit.firstTick >= actor.bornTick
    && Number.isSafeInteger(visit.lastTick) && visit.lastTick <= (actor.deathTick ?? world.tick)
    && Number.isSafeInteger(visit.visits) && visit.visits > 0 && visit.visits <= visit.lastTick - visit.firstTick + 1
    && (visit.visits === 1) === (visit.firstTick === visit.lastTick);
}

export function validFlowerMemory(world) {
  const { flowerVisits: list, flowerGlow, flowerDreamColor } = world.personality;
  if (list === undefined) return flowerGlow === undefined && flowerDreamColor === undefined;
  return Array.isArray(list) && list.length > 0 && list.length <= MAX_EXPERIENCES
    && list.every((v, i) => validVisit(world, world.actor ?? world.characters[0], v)
      && (!i || v.lastTick > list[i - 1].lastTick))
    && new Set(list.map(v => v.id)).size === list.length
    && (flowerGlow === undefined || validStrength(flowerGlow))
    && (flowerDreamColor === undefined || flowerDreamColor === list.at(-1).color);
}
