import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight, seasonInfo } from './time.js';
import { tileAt } from './spatial.js';

export const MAX_BUTTERFLIES = 3;
export const BUTTERFLY_SPEED = 0.035;
export const POLLINATION_TICKS = 40;
export const BUTTERFLY_VISITOR_SPEED = 0.06;
export const BUTTERFLY_MAX_STAY = 840;
export const BUTTERFLY_MAX_ROAM = 140;
export const BUTTERFLY_MAX_GAP = 960;
export const BUTTERFLY_MARGIN = 2;

/** 過去の訪花は補わず、現在の花か寝床の位置から少数の蝶を導入する。 */
export function initializePollinators(world, { overwrite = false } = {}) {
  if (world.simulationVersion >= 41) {
    if (overwrite || !world.butterflies || !world.butterflyTraffic) initializeButterflyTraffic(world);
    if (world.stats.butterflyVisits === undefined) world.stats.butterflyVisits = 0;
    return world;
  }
  if (overwrite || !world.butterflies) {
    const anchors = [...world.flowers].sort((a, b) => a.id - b.id);
    world.butterflies = Array.from({ length: MAX_BUTTERFLIES }, (_, id) => {
      const point = anchors[id] ?? world.nest;
      return { id, x: point.x, y: point.y, targetFlowerId: null, lastFlowerId: null, visitTicks: 0 };
    });
  }
  if (overwrite || world.stats.butterflyVisits === undefined) world.stats.butterflyVisits = 0;
  return world;
}

export function butterfliesActive(world) {
  return world.weather === 'sunny' && daylight(world) > 0.2 && seasonInfo(world).temperature > 10;
}

function visitable(world, flower) {
  const tile = tileAt(world, flower.x, flower.y);
  return flower.phase === 'bloom' && flower.vitality > 0.14 && flower.reserve > 0
    && tile?.terrain === 'land' && (tile.snow ?? 0) < 0.35;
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

/** 現在の位置・訪花途中を保つ旧40移行と、空の庭からの開始を区別する。乱数は進めない。 */
export function initializeButterflyTraffic(world, { preserveExisting = false } = {}) {
  if (!preserveExisting) world.butterflies = [];
  world.butterflyTraffic = { nextArrivalTick: 0,
    nextId: Math.max(-1, ...world.butterflies.map(butterfly => butterfly.id)) + 1 };
  world.butterflyTraffic.nextArrivalTick = nextArrival(world);
  for (const butterfly of world.butterflies) {
    const hasTarget = butterfly.targetFlowerId !== null;
    Object.assign(butterfly, { phase: hasTarget ? 'flower' : 'wander',
      remainingTicks: visitorDuration(world, butterfly.id, 'stay', 480, BUTTERFLY_MAX_STAY),
      roamTicks: hasTarget ? 0 : visitorDuration(world, butterfly.id, 'roam', 60, BUTTERFLY_MAX_ROAM),
      destination: hasTarget ? null : roamingPoint(world, butterfly) });
  }
  if (world.stats.butterflyVisits === undefined) world.stats.butterflyVisits = 0;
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

function chooseFlower(butterfly, flowers) {
  const score = flower => Math.hypot(flower.x - butterfly.x, flower.y - butterfly.y)
    + (flower.id === butterfly.lastFlowerId && flowers.length > 1 ? 8 : 0) + (flower.pollination ?? 0) * 4;
  return flowers.reduce((best, flower) => !best || score(flower) < score(best)
    || (score(flower) === score(best) && flower.id < best.id) ? flower : best, null);
}

function updateVisitors(world) {
  const active = butterfliesActive(world);
  const flowers = active ? world.flowers.filter(flower => visitable(world, flower)) : [];
  if (world.butterflies.length === 0) {
    if (world.tick < world.butterflyTraffic.nextArrivalTick || !active || !flowers.length) return;
    const id = world.butterflyTraffic.nextId++;
    // 開花株に近い縁を入口にし、短い滞在を遠い横断だけで使い切らない。
    const anchor = flowers[visitorHash(world, id, 'entry') % flowers.length];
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
        const target = chooseFlower(butterfly, flowers);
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
        target.pollination = clamp((target.pollination ?? 0) + 0.34);
        world.stats.butterflyVisits += 1;
        butterfly.lastFlowerId = target.id;
        beginWandering(world, butterfly);
      }
    }
    survivors.push(butterfly);
  }
  world.butterflies = survivors;
  if (survivors.length === 0) world.butterflyTraffic.nextArrivalTick = nextArrival(world);
}

/** 移動、到着後の滞在、受粉を世界tickで計算。描画頻度で位置や種数は変わらない。 */
export function updatePollinators(world) {
  if (world.simulationVersion < 40) return;
  if (world.simulationVersion >= 41) { updateVisitors(world); return; }
  const active = butterfliesActive(world);
  const flowers = active ? world.flowers.filter(flower => visitable(world, flower)) : [];
  const assigned = new Map();
  for (const butterfly of world.butterflies) {
    if (!active || flowers.length === 0) {
      butterfly.targetFlowerId = null;
      butterfly.visitTicks = 0;
      continue;
    }
    let target = flowers.find(flower => flower.id === butterfly.targetFlowerId);
    if (!target) {
      const score = flower => Math.hypot(flower.x - butterfly.x, flower.y - butterfly.y)
        + (flower.id === butterfly.lastFlowerId && flowers.length > 1 ? 8 : 0)
        + (assigned.get(flower.id) ?? 0) * 5 + (flower.pollination ?? 0) * 4;
      target = flowers.reduce((best, flower) => !best || score(flower) < score(best)
        || (score(flower) === score(best) && flower.id < best.id) ? flower : best, null);
      butterfly.targetFlowerId = target.id;
      butterfly.visitTicks = 0;
    }
    assigned.set(target.id, (assigned.get(target.id) ?? 0) + 1);
    const dx = target.x - butterfly.x, dy = target.y - butterfly.y;
    const range = Math.hypot(dx, dy);
    if (range > 0) {
      const amount = Math.min(BUTTERFLY_SPEED, range);
      butterfly.x = range <= BUTTERFLY_SPEED ? target.x : butterfly.x + dx / range * amount;
      butterfly.y = range <= BUTTERFLY_SPEED ? target.y : butterfly.y + dy / range * amount;
      butterfly.visitTicks = 0;
      continue;
    }
    butterfly.visitTicks += 1;
    if (butterfly.visitTicks < POLLINATION_TICKS) continue;
    target.pollination = clamp((target.pollination ?? 0) + 0.34);
    world.stats.butterflyVisits += 1;
    butterfly.lastFlowerId = target.id;
    butterfly.targetFlowerId = null;
    butterfly.visitTicks = 0;
  }
}
