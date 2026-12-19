import { FLOWER_LIGHT_CAPACITY } from '../core/config.js';
import { distance, findPath, isWalkable, tileAt } from '../simulation/spatial.js';
import { daylight, dayInfo, seasonInfo } from '../simulation/time.js';
import { flowerSiteQuality, flowerWarmth, flowerCanUseLight } from '../simulation/ecology.js';
import { recordEventAt } from '../simulation/events.js';

export const SHARE_LIGHT_TICKS = 32;
export const LIGHT_GIFT_MAX = 8;
export const LIGHT_GIFT_RATIO = 0.02;

export function initializeFlowerLight(world) {
  for (const flower of world.flowers) if (flower.lightReserve === undefined) flower.lightReserve = 0;
  if (world.character.lightTarget === undefined) world.character.lightTarget = null;
  if (world.stats.lightGifts === undefined) world.stats.lightGifts = 0;
  return world;
}

export function isLightSharingPoint(flower, point) {
  return Boolean(flower && point && flower.y === point.y && Math.abs(flower.x - point.x) === 3);
}

function suitableFlower(world, flower) {
  if (!flower) return false;
  const tile = tileAt(world, flower.x, flower.y);
  return tile?.terrain === 'land' && flowerCanUseLight(flower,
    flowerSiteQuality(tile, flower.kind, null, world.simulationVersion), flowerWarmth(flower.kind, seasonInfo(world)));
}

export function canStartLightSharing(world) {
  const c = world.character;
  return world.simulationVersion >= 30 && c.carrying === null && world.weather !== 'rain'
    && dayInfo(world).phase !== '夜' && daylight(world) > 0
    && c.light >= 70 && c.energy >= 60 && c.hunger < 40;
}

/** 候補を作るだけ。株の興味乱数はbehaviorが一度だけ使う。 */
export function lightSharingPlans(world, flower) {
  const c = world.character;
  if (!canStartLightSharing(world) || distance(c, flower) > 5 || !suitableFlower(world, flower)
    || flower.lightReserve > 0.04 || world.characters?.some(a => a.character.lightTarget?.id === flower.id)) return [];
  const plans = [];
  for (const x of [flower.x - 3, flower.x + 3]) {
    const point = { x, y: flower.y };
    if (distance(c, point) > 4 || !isWalkable(world, point.x, point.y)
      || world.flowers.some(other => distance(point, other) === 0)) continue;
    const path = findPath(world, c, point);
    if (path !== null) plans.push({ ...point, path });
  }
  return plans;
}

export function lightSharingSubject(world) {
  const target = world.character.lightTarget;
  if (!target || !Number.isInteger(target.id)) return null;
  const flower = world.flowers.find(item => item.id === target.id && item.x === target.x && item.y === target.y);
  return suitableFlower(world, flower) ? flower : null;
}

export function canContinueLightSharing(world) {
  const c = world.character, flower = lightSharingSubject(world);
  return world.simulationVersion >= 30 && c.intent === 'shareLight' && c.carrying === null
    && world.weather !== 'rain' && dayInfo(world).phase !== '夜' && daylight(world) > 0
    && c.hunger < 48 && c.energy >= 25 && c.light > 60 && Boolean(flower)
    && isLightSharingPoint(flower, c.target) && isWalkable(world, c.target.x, c.target.y);
}

function pendingGift(world, flower) {
  const received = Math.min(FLOWER_LIGHT_CAPACITY - flower.lightReserve,
    Math.max(0, world.character.light - 60) * LIGHT_GIFT_RATIO, LIGHT_GIFT_MAX * LIGHT_GIFT_RATIO);
  return { amount: received / LIGHT_GIFT_RATIO, received };
}

/** 本体/字幕/粒で同じ実対象を使う。描画時刻・乱数・世界を変更しない。 */
export function lightSharingPose(world) {
  const c = world.character;
  if (!c || c.action !== 'shareLight' || !canContinueLightSharing(world)
    || !Array.isArray(c.path) || c.path.length || c.target.x !== c.x || c.target.y !== c.y
    || !Number.isInteger(c.actionTicks) || c.actionTicks < 0 || c.actionTicks >= SHARE_LIGHT_TICKS) return null;
  const flower = lightSharingSubject(world), gift = pendingGift(world, flower);
  return gift.received > 0 ? { flower, facing: flower.x > c.x ? 'right' : 'left', ...gift } : null;
}

/** 完了時だけ一度移す。行動中の生育や途中資源は作らない。 */
export function completeLightSharing(world) {
  const c = world.character;
  if (c.action !== 'shareLight' || !canContinueLightSharing(world)
    || !Array.isArray(c.path) || c.path.length || c.target.x !== c.x || c.target.y !== c.y
    || !Number.isInteger(c.actionTicks) || c.actionTicks < SHARE_LIGHT_TICKS) return null;
  const flower = lightSharingSubject(world), gift = pendingGift(world, flower);
  if (!(gift.received > 0)) return null;
  const before = flower.lightReserve;
  flower.lightReserve = Math.min(FLOWER_LIGHT_CAPACITY, before + gift.received);
  const received = flower.lightReserve - before, amount = received / LIGHT_GIFT_RATIO;
  if (!(received > 0)) return null;
  c.light -= amount;
  world.stats.lightGifts += 1;
  if (world.simulationVersion >= 44) flower.lightGifts = (flower.lightGifts ?? 0) + 1;
  if (world.actor && !world.social.caredFlowers.includes(flower.id)) world.social.caredFlowers.push(flower.id);
  recordEventAt(world, 'light-gift', `小花へ光を分けた（${flower.x + 1}, ${flower.y + 1}）。`, flower, { flowerId: flower.id });
  return { flower, amount, received };
}
