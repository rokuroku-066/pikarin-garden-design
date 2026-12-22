import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight, seasonInfo } from './time.js';
import { neighbors, tileAt } from './spatial.js';
import { recordFact } from './events.js';
import { petalOpening } from './petals.js';
import { butterflyInterest, inheritPreference, pollinationGain } from './coevolution.js';

export const MAX_BUTTERFLIES = 3;
export const POLLINATION_TICKS = 40;
export const BUTTERFLY_VISITOR_SPEED = 0.06;
export const BUTTERFLY_MAX_STAY = 840;
export const BUTTERFLY_MAX_ROAM = 140;
export const BUTTERFLY_MAX_GAP = 960;
export const BUTTERFLY_MARGIN = 2;

export function butterfliesActive(world) {
  return world.weather === 'sunny' && daylight(world) > 0.2 && seasonInfo(world).temperature > 10;
}

export function visitable(world, flower) {
  const tile = tileAt(world, flower.x, flower.y);
  return flower.phase === 'bloom' && flower.vitality > 0.14 && flower.reserve > 0
    && tile?.terrain === 'land';
}

const visitorHash = (world, id, purpose) => hashString(`${world.config.seed}:butterfly:${world.tick}:${id}:${purpose}`);
const visitorDuration = (world, id, purpose, low, high) => low + visitorHash(world, id, purpose) % (high - low + 1);

function nextArrival(world) {
  return world.tick + visitorDuration(world, world.butterflyTraffic.nextId, 'gap', 480, BUTTERFLY_MAX_GAP);
}

function roamingPoint(world, butterfly) {
  const h = visitorHash(world, butterfly.id, 'roam-point');
  const [dx, dy] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]][h % 8];
  const span = 3 + (h >>> 6) % 4;
  const point = { x: clamp(Math.round(butterfly.x) + dx * span, 0, world.width - 1),
    y: clamp(Math.round(butterfly.y) + dy * span, 0, world.height - 1) };
  // 端へ向く候補が同じ地点になっても、最低一セルは庭の内側へ進む。
  if (point.x === butterfly.x && point.y === butterfly.y) {
    if (world.width > 1) point.x += point.x < world.width / 2 ? 1 : -1;
    else if (world.height > 1) point.y += point.y < world.height / 2 ? 1 : -1;
  }
  return point;
}

function outsidePoint(world, point) {
  const candidates = [{ x: -BUTTERFLY_MARGIN, y: clamp(point.y, 0, world.height - 1) },
    { x: world.width - 1 + BUTTERFLY_MARGIN, y: clamp(point.y, 0, world.height - 1) },
    { x: clamp(point.x, 0, world.width - 1), y: -BUTTERFLY_MARGIN },
    { x: clamp(point.x, 0, world.width - 1), y: world.height - 1 + BUTTERFLY_MARGIN }];
  return candidates.reduce((best, candidate) => Math.hypot(candidate.x - point.x, candidate.y - point.y)
    < Math.hypot(best.x - point.x, best.y - point.y) ? candidate : best);
}

export function initializePollinators(world) {
  world.butterflies = [];
  world.butterflyTraffic = { nextArrivalTick: 0, nextId: 0 };
  world.butterflyTraffic.nextArrivalTick = nextArrival(world);
  world.stats.butterflyVisits = 0;
  return world;
}

function beginWandering(world, butterfly) {
  butterfly.phase = 'wander';
  butterfly.targetFlowerId = null;
  butterfly.visitTicks = 0;
  butterfly.roamTicks = visitorDuration(world, butterfly.id, 'roam', 60, BUTTERFLY_MAX_ROAM);
  butterfly.destination = roamingPoint(world, butterfly);
}

function beginLeaving(world, butterfly) {
  butterfly.phase = 'leave';
  butterfly.remainingTicks = 0;
  butterfly.roamTicks = 0;
  butterfly.targetFlowerId = null;
  butterfly.visitTicks = 0;
  butterfly.destination = outsidePoint(world, butterfly);
}

/** 到着まで位置を一歩ずつ進める。除去や訪花は目的地に達してから行う。 */
function moveVisitor(butterfly, target) {
  const dx = target.x - butterfly.x, dy = target.y - butterfly.y;
  const range = Math.hypot(dx, dy);
  if (range <= BUTTERFLY_VISITOR_SPEED) {
    butterfly.x = target.x; butterfly.y = target.y;
    return true;
  }
  butterfly.x += dx / range * BUTTERFLY_VISITOR_SPEED;
  butterfly.y += dy / range * BUTTERFLY_VISITOR_SPEED;
  return false;
}

// 足跡が重なるほど遠くから見つけやすい。どんなに集まっても距離の効果は半分以上残す。
function visibility(world, flower) {
  if (world.simulationVersion === 51) return 1;
  const strength = ({ x, y }) => tileAt(world, x, y).flowerGlow?.strength ?? 0;
  let light = strength(flower);
  for (const point of neighbors(world, flower.x, flower.y)) light += strength(point);
  return 1 + light / (1 + light);
}

export function chooseFlower(world, butterfly, flowers) {
  let best = null, minimum = Infinity;
  const light = world.simulationVersion >= 55 ? daylight(world) : null;
  for (const flower of flowers) {
    const opening = light === null ? 1 : petalOpening(world, flower, light);
    const interest = world.simulationVersion >= 64 ? butterflyInterest(world, butterfly, flower) : 1;
    const score = Math.hypot(flower.x - butterfly.x, flower.y - butterfly.y) * (2 - opening) / visibility(world, flower) / interest
      + (flower.id === butterfly.lastFlowerId && flowers.length > 1 ? 8 : 0) + (flower.pollination ?? 0) * 4;
    if (score < minimum || (score === minimum && flower.id < best.id)) {
      best = flower;
      minimum = score;
    }
  }
  return best;
}

/** 移動、到着後の滞在、受粉を世界tickで計算する。 */
export function updatePollinators(world) {
  const active = butterfliesActive(world);
  const flowers = active ? world.flowers.filter(flower => visitable(world, flower)) : [];
  if (world.butterflies.length === 0) {
    if (world.tick < world.butterflyTraffic.nextArrivalTick || !active || !flowers.length) return;
    const id = world.butterflyTraffic.nextId++;
    // 開花株に近い縁を入口にし、短い滞在を遠い横断だけで使い切らない。
    const anchor = flowers[visitorHash(world, id, 'entry') % flowers.length];
    if (world.simulationVersion >= 64) inheritPreference(world, id, anchor);
    const point = outsidePoint(world, anchor);
    const butterfly = { id, ...point, targetFlowerId: null, lastFlowerId: null, visitTicks: 0,
      remainingTicks: visitorDuration(world, id, 'stay', 480, BUTTERFLY_MAX_STAY) };
    beginWandering(world, butterfly);
    world.butterflies.push(butterfly);
    return;
  }

  const survivors = [];
  for (const butterfly of world.butterflies) {
    if (butterfly.phase !== 'leave') {
      butterfly.remainingTicks = Math.max(0, butterfly.remainingTicks - 1);
      if (!active || flowers.length === 0 || butterfly.remainingTicks === 0) beginLeaving(world, butterfly);
    }
    if (butterfly.phase === 'leave') {
      if (!moveVisitor(butterfly, butterfly.destination)) survivors.push(butterfly);
      continue;
    }
    if (butterfly.phase === 'wander') {
      const reached = moveVisitor(butterfly, butterfly.destination);
      butterfly.roamTicks -= 1;
      if (butterfly.roamTicks === 0) {
        const target = chooseFlower(world, butterfly, flowers);
        butterfly.phase = 'flower'; butterfly.targetFlowerId = target.id; butterfly.destination = null;
      } else if (reached) butterfly.destination = roamingPoint(world, butterfly);
      survivors.push(butterfly);
      continue;
    }
    const target = flowers.find(flower => flower.id === butterfly.targetFlowerId);
    if (!target) {
      beginWandering(world, butterfly);
      survivors.push(butterfly);
      continue;
    }
    if (butterfly.x !== target.x || butterfly.y !== target.y) {
      moveVisitor(butterfly, target);
      butterfly.visitTicks = 0;
    } else {
      butterfly.visitTicks += 1;
      if (butterfly.visitTicks === POLLINATION_TICKS) {
        const previous = world.flowers.find(flower => flower.id === butterfly.lastFlowerId);
        if (previous?.heritage && previous !== target) {
          target.pollen = { id: previous.id, heritage: { ...previous.heritage } };
        }
        recordFact(world, 'pollination', { flowerId: target.id });
        const gain = world.simulationVersion >= 64 ? pollinationGain(world, butterfly, target) : .34;
        target.pollination = clamp((target.pollination ?? 0) + gain);
        world.stats.butterflyVisits += 1;
        butterfly.lastFlowerId = target.id;
        beginWandering(world, butterfly);
      }
    }
    survivors.push(butterfly);
  }
  world.butterflies = survivors;
  if (survivors.length === 0) {
    if (world.simulationVersion >= 64) world.coevolution.visitor = null;
    world.butterflyTraffic.nextArrivalTick = nextArrival(world);
  }
}
