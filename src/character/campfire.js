import { isClaimed, NEARBY_RADIUS } from '../simulation/actors.js';
import { CAMPFIRE_TICKS, clearGround, fireSiteAvailable, isWarming } from '../simulation/campfire.js';
import { recordEventAt } from '../simulation/events.js';
import { distance, findPath, tileAt } from '../simulation/spatial.js';
import { dayInfo, daylight } from '../simulation/time.js';
import { LEAF_BUNDLE as BUNDLE } from './plant-leaves.js';
import { isBedtime } from './sleep.js';

const LIGHT_TICKS = 16;
const RANGE = 6;

function ready(world) {
  const { actor, character: c, social } = world;
  return c.hunger < 48 && c.energy >= 40 && (c.light >= 48 || !daylight(world))
    && world.weather !== 'rain' && !isBedtime(world) && !social.seed && !social.fruit && !social.packed
    && social.invitationUntil <= world.tick && !world.group?.split?.builders.includes(actor?.id);
}

// 炎を挟んで向かい合えるよう、左右を先に使う。移動中の子の立ち位置も空けておく。
function openSeats(world, fire) {
  const { x, y } = fire;
  return [{ x: x - 2, y }, { x: x + 2, y }, { x, y: y - 2 }, { x, y: y + 2 }]
    .filter(p => clearGround(world, p) && !isClaimed(world, 'warmByFire', p)
      && !world.characters.some(a => a.character !== world.character && !distance(a.character, p)));
}

function seatPlan(world, fire, from) {
  for (const seat of openSeats(world, fire)) {
    const path = findPath(world, from, seat);
    if (path && path.length <= RANGE + 2) return { seat, path };
  }
  return null;
}

function nearbyGround(world, accept) {
  const { x, y } = world.character, points = [];
  for (let dy = -RANGE; dy <= RANGE; dy++) for (let dx = -RANGE; dx <= RANGE; dx++) {
    if (Math.abs(dx) + Math.abs(dy) > RANGE) continue;
    const p = { x: x + dx, y: y + dy };
    if (accept(p)) points.push(p);
  }
  return points;
}

export function tryGatherFirewood(world, start) {
  const { character: c, lastCampfireTick } = world;
  const { day, phase } = dayInfo(world);
  if (phase !== '夕方' || world.campfire || c.carrying || c.hunger > 44 || !ready(world)
    || (lastCampfireTick !== null && dayInfo({ tick: lastCampfireTick }).day === day)
    || world.characters.some(a => a.character.fireTarget)) return false;
  const twigs = nearbyGround(world, p => tileAt(world, p.x, p.y)?.twigs >= BUNDLE
    && !isClaimed(world, 'gather', p) && !isClaimed(world, 'invent', p));
  if (!twigs.length) return false;
  twigs.sort((a, b) => distance(c, a) - distance(c, b));
  // 仲間が通る寝床の近くや、広く囲める場所を優先する。
  const sites = nearbyGround(world, p => fireSiteAvailable(world, p))
    .map(p => ({ point: p, spaces: openSeats(world, p).length })).filter(s => s.spaces >= 2);
  if (!sites.length) return false;
  for (const twig of twigs) {
    const path = findPath(world, c, twig);
    if (!path || path.length > RANGE + 2) continue;
    const score = s => distance(twig, s.point) + distance(world.nest, s.point) - s.spaces * 2;
    sites.sort((a, b) => score(a) - score(b));
    for (const { point } of sites) {
      if (!seatPlan(world, point, twig) || !start(world, 'gather', twig, path)) continue;
      c.fireTarget = point;
      c.materialKind = 'twig';
      c.lastLeisureTick = world.tick;
      return true;
    }
  }
  return false;
}

function faceFire(c, fire) {
  c.facing = fire.x > c.x ? 'right' : fire.x < c.x ? 'left' : fire.y > c.y ? 'front' : 'back';
}

export function carryFirewood(world, start) {
  const c = world.character, fire = c.fireTarget;
  const plan = seatPlan(world, fire, c);
  if (!plan || !start(world, 'lightFire', plan.seat, plan.path)) return false;
  c.fireTarget = fire;
  if (!c.path.length) faceFire(c, fire);
  return true;
}

function arrive(world) {
  const { character, campfire } = world;
  faceFire(character, campfire);
  if (world.characters.some(a => a.character !== character && isWarming(world, a.character))) {
    recordEventAt(world, 'campfire-join', '仲間と一緒に焚火を囲んだ。', campfire);
  }
}

export function tryJoinFire(world, start) {
  const { actor, character: c, campfire: fire, social, outings } = world;
  if (!fire || c.carrying || distance(c, fire) > NEARBY_RADIUS || !ready(world)
    || (social.task && social.task.kind !== 'stroll')
    || outings.trips.some(t => t.id === actor?.id) || outings.pauses.some(p => p.id === actor?.id)) return false;
  const plan = seatPlan(world, fire, c);
  if (!plan || world.tick + plan.path.length * 3 + c.moveCooldown >= fire.litTick + CAMPFIRE_TICKS
    || !start(world, 'warmByFire', plan.seat, plan.path)) return false;
  social.task = null;
  c.lastLeisureTick = world.tick;
  if (!c.path.length) arrive(world);
  return true;
}

export function preparingFire(world) {
  const { character: c } = world;
  return !world.campfire && ready(world) && fireSiteAvailable(world, c.fireTarget);
}

// false で中断。点火まで手元に残すので、ほかの材料と同じ手順で一束だけ戻せる。
export function stepFire(world, start, move) {
  const { character: c, campfire } = world;
  const lighting = c.intent === 'lightFire';
  if (lighting ? !preparingFire(world) : !campfire || !ready(world)) return false;
  if (!clearGround(world, c.target)) return false;
  if (c.path.length) {
    move(world);
    if (!c.target) return false;
    if (!c.path.length) {
      if (lighting) faceFire(c, c.fireTarget);
      else arrive(world);
    }
    return true;
  }
  if (!lighting || c.actionTicks < LIGHT_TICKS) return true;
  const fire = c.fireTarget;
  if (world.characters.some(({ character }) => !distance(character, fire)
    || character.path.some(p => !distance(p, fire)))) return false;
  world.campfire = { ...fire, litTick: world.tick };
  world.lastCampfireTick = world.tick;
  c.carrying = c.materialKind = c.carryingFrom = c.carriedTraits = null;
  start(world, 'warmByFire', c, []);
  faceFire(c, fire);
  recordEventAt(world, 'campfire', '集めた小枝で焚火をおこした。', fire);
  return true;
}
