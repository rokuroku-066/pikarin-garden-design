import { recordEvent } from '../simulation/events.js';
import { watchingBird } from '../simulation/birds.js';
import { footingWater } from '../simulation/hydrology.js';
import { distance, findPath, isWalkable, tileAt } from '../simulation/spatial.js';
import { dayInfo, daylight } from '../simulation/time.js';
import { flowerViewingPoints } from './flower-memory.js';

export const STROLL_WATER_PENALTY = 8;
const RANGE = 6;

export function initializeWalks(world) {
  world.social.walks = { lastDay: 0, flower: null };
}

// 迂回した時に花を見た足場を覚え、同じ株が咲いていれば優先して戻る。
function rememberedFlower(world) {
  const spot = world.social.walks.flower;
  return spot && world.flowers.find(flower => flower.id === spot.id && flower.phase === 'bloom'
    && distance(spot, flower) === 1);
}

// 同じ場所に新しい株が育っても、前に会った花には数えない。
function familiarViews(world) {
  const views = new Map();
  for (const visit of world.personality?.flowerVisits ?? []) {
    const flower = world.flowers.find(f => f.id === visit.id && f.phase === 'bloom');
    if (!flower) continue;
    for (const point of flowerViewingPoints(flower)) {
      if (!isWalkable(world, point.x, point.y) || world.flowers.some(f => !distance(f, point))) continue;
      const key = point.y * world.width + point.x;
      if ((views.get(key)?.visits ?? 0) <= visit.visits) views.set(key, { flower, visits: visit.visits });
    }
  }
  return views;
}

export function detourFlowerAtStop(world) {
  const spot = world.social.walks.flower;
  return spot && !distance(world.character, spot) && rememberedFlower(world);
}

export function flowerAtStop(world) {
  if (watchingBird(world)) return null;
  const c = world.character;
  return detourFlowerAtStop(world) || familiarViews(world).get(c.y * world.width + c.x)?.flower;
}

export function scenery(world, point) {
  const tile = tileAt(world, point.x, point.y);
  if (tile.stone) return '飛び石';
  if (world.flowers.some(f => f.phase === 'bloom' && distance(point, f) === 1)) return '花のそば';
  if (tile.shore) return '水辺';
  if (tile.shade > .4) return '木陰';
  if (tile.wear >= .4) return '踏み道';
  return '草地';
}

// 行きはいつもの場所へ。帰りの寄り道だけ、前回の終点と今日最初に寄る場所を基準に比べる。
function nextStop(world, places, first) {
  const previous = world.simulationVersion >= 59 && world.social.choices.find(item => item.kind === 'stroll');
  const start = previous && scenery(world, first);
  let best, highest = -Infinity;
  for (const { point, score } of places) {
    const steps = distance(first, point);
    if (steps < 2 || steps > RANGE) continue;
    if (!previous) return point;
    const view = scenery(world, point);
    const interest = score + (view !== start ? 4 : 0) + (view === '花のそば' ? 2 : 0)
      - 3 * Math.max(0, 3 - distance(previous, point));
    if (interest > highest) {
      highest = interest;
      best = point;
    }
  }
  return best;
}

export function strollPlan(world) {
  const c = world.character, walks = world.social.walks;
  if (walks.lastDay === dayInfo(world).day || !daylight(world) || c.hunger >= 43 || c.energy < 40) return null;
  const returning = rememberedFlower(world);
  const views = familiarViews(world);
  const places = [];
  for (let y = c.y - RANGE; y <= c.y + RANGE; y++) {
    for (let x = c.x - RANGE; x <= c.x + RANGE; x++) {
      const point = { x, y }, tile = tileAt(world, x, y);
      const steps = distance(point, c);
      if (tile?.terrain !== 'land' || steps > RANGE || !steps || footingWater(tile) > 0.2) continue;
      const flowerStop = returning && !distance(point, walks.flower);
      if (!flowerStop && tile.visits < 2) continue;
      const familiar = c.experiences.some(item => !distance(item, point));
      const interest = Math.min(10, tile.visits) + (familiar ? 3 : 0) + (tile.shore ? 1 : 0);
      const visits = views.get(y * world.width + x)?.visits ?? 0;
      places.push({ point, score: flowerStop ? Infinity : interest + Math.sqrt(visits * tile.visits) });
    }
  }
  places.sort((a, b) => b.score - a.score || distance(a.point, c) - distance(b.point, c));
  for (const { point: first } of places) {
    const second = nextStop(world, places, first);
    if (second) return { kind: 'stroll', stops: [first, second], index: 0, target: first, detour: null };
  }
  return null;
}

export function strollPath(world, task) {
  return findPath(world, world.character, task.target, { waterPenalty: STROLL_WATER_PENALTY });
}

export function strollStep(world, task, move) {
  const c = world.character;
  if (c.moveCooldown) {
    move(world);
    return true;
  }
  // 足を踏み出す時に水たまりと飛び石を再確認する。分かれ道から合流地点の手前までが迂回。
  const path = strollPath(world, task);
  if (!path?.length) return false;
  if (c.path.length !== path.length) delete c.shortcut;
  if (!task.detour || !path.some(point => !distance(point, task.detour))) {
    const usual = findPath(world, c, task.target, { waterPenalty: 0 });
    task.detour = path.find(point => usual.some(step => !distance(point, step)));
  }
  if (!distance(path[0], task.detour)) task.detour = null;
  c.path = path;
  move(world);
  if (!task.detour || rememberedFlower(world)) return true;
  const flower = world.flowers.find(item => item.phase === 'bloom' && distance(c, item) === 1);
  if (flower) {
    world.social.walks.flower = { x: c.x, y: c.y, id: flower.id };
    recordEvent(world, 'stroll-flower', '水をよけて通った道で、お花を見つけたよ。', {
      x: flower.x, y: flower.y, flowerId: flower.id,
    });
  }
  return true;
}

export function validWalks(world, point) {
  const { walks, task } = world.social;
  if (!Number.isSafeInteger(walks?.lastDay) || walks.lastDay < 0 || walks.lastDay > dayInfo(world).day) return false;
  const land = p => point(p) && isWalkable(world, p.x, p.y);
  const flower = walks.flower;
  if (flower !== null && (!land(flower) || !Number.isSafeInteger(flower.id)
    || flower.id < 0 || flower.id >= world.nextFlowerId)) return false;
  if (task?.kind !== 'stroll') return true;
  return Array.isArray(task.stops) && task.stops.length === 2 && task.stops.every(land)
    && distance(...task.stops) >= 2 && distance(...task.stops) <= RANGE
    && [0, 1].includes(task.index) && point(task.target) && !distance(task.stops[task.index], task.target)
    && (task.detour === null || (land(task.detour) && world.character.path.some(p => !distance(p, task.detour))));
}
