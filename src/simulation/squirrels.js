import { clamp, ENVIRONMENT_INTERVAL, MAX_SEEDS, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { validHeritage } from '../progression/garden.js';
import { openPlantingSite } from '../progression/lineage.js';
import { bushCrowdsPoint } from './bushes.js';
import { recordEventAt } from './events.js';
import { inheritHeritage } from './heritage.js';
import { distance, findPath, isWalkable, neighbors, tileAt } from './spatial.js';

const CACHE_LIMIT = 6;
const lifetime = 2 * TICKS_PER_DAY;
const quiet = (world, p) => tileAt(world, p.x, p.y).visits - p.visits < 2;

// 掘り返すときも隣の陸から近づく。道ができた隠し場所にはもう戻らない。
export function returnSite(world) {
  if (!(world.simulationVersion >= 64)) return null;
  return world.landscape.buried.find(p => world.tick - p.tick >= TICKS_PER_DAY / 2 && quiet(world, p)
    && neighbors(world, p.x, p.y).length) ?? null;
}

function empty(world, point) {
  return openPlantingSite(world, point, 'tree') && !bushCrowdsPoint(world, point)
    && !world.landscape.buried.some(p => !distance(point, p))
    && !world.foodCaches.some(p => !distance(point, p));
}

function hidingPath(world, guest) {
  const choices = [];
  for (let y = guest.y - 6; y <= guest.y + 6; y++) {
    for (let x = guest.x - 6; x <= guest.x + 6; x++) {
      const tile = tileAt(world, x, y);
      if (!tile || distance(guest, { x, y }) > 6 || tile.wear > .2 || tile.fertility <= .24
        || !empty(world, { x, y })) continue;
      choices.push({ x, y });
    }
  }
  if (!choices.length) return null;
  const offset = hashString(world.config.seed + ':burrow:' + guest.since);
  for (let i = 0; i < choices.length; i++) {
    const path = findPath(world, guest, choices[(i + offset) % choices.length]);
    if (path?.length && path.length <= 6) return path;
  }
  return null;
}

export function startSquirrelTrip(world, guest) {
  const site = returnSite(world);
  if (site || world.landscape.buried.length >= CACHE_LIMIT) return;
  const tree = world.trees.find(t => distance(t, guest) === 1 && t.growth >= .8 && t.fruit >= 3);
  if (!tree) return;
  const path = hidingPath(world, guest);
  if (!path) return;
  tree.fruit -= 1;
  world.landscape.carry = { path, since: guest.since, treeId: tree.id, heritage: inheritHeritage(world, tree) };
}

// 次の一歩を来訪者の移動処理に渡す。観察で足を止めた間は運搬も進めない。
export function squirrelStep(world, guest) {
  const state = world.landscape;
  const carried = state.carry;
  if (!carried) {
    if (guest.moved !== guest.since) return;
    const site = returnSite(world);
    if (!site || distance(guest, site) !== 1 || site.tick >= guest.since) return;
    state.buried.splice(state.buried.indexOf(site), 1);
    recordEventAt(world, 'squirrel-find', 'リスが埋めた実を掘り返して食べた。', site, site);
    return { x: site.x, y: site.y };
  }
  const next = carried.path.shift();
  if (carried.path.length === 0) {
    if (empty(world, next)) {
      const visits = tileAt(world, next.x, next.y).visits;
      state.buried.push({ ...next, tick: world.tick, visits, treeId: carried.treeId, heritage: carried.heritage });
      recordEventAt(world, 'squirrel-hide', 'リスが木の実を土に隠した。', next, carried);
    } else {
      recordEventAt(world, 'squirrel-leave', '隠す場所が埋まって、リスは実を持ち帰った。', next, carried);
    }
    state.carry = null;
  }
  return next;
}

export function updateBuriedFruit(world) {
  const state = world.landscape;
  if (!state.buried.length) return;
  state.buried = state.buried.filter(site => {
    const busy = !quiet(world, site);
    if (!busy && world.tick - site.tick < lifetime) return true;
    const { x, y, treeId, heritage } = site;
    if (world.seeds.length < MAX_SEEDS) {
      world.seeds.push({ x, y, age: 0, parents: [treeId], heritage, buriedAt: site.tick });
      recordEventAt(world, 'squirrel-seed', busy ? '足音が増えて、リスの隠した実が種になった。'
        : 'リスが取りに来なかった実から種が残った。', site, site);
    } else {
      const tile = tileAt(world, x, y);
      tile.fertility = clamp(tile.fertility + .02);
    }
    return false;
  });
}

export function validSquirrelTrip(world) {
  const { carry, buried } = world.landscape;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const point = p => count(p?.x) && count(p.y) && isWalkable(world, p.x, p.y);
  const source = id => count(id) && id < world.nextTreeId;
  const times = new Set();
  const validTime = t => count(t) && t <= world.tick && !times.has(t) && times.add(t);
  for (const seed of world.seeds) if (seed.buriedAt !== undefined && !(validTime(seed.buriedAt)
    && seed.parents?.length === 1 && source(seed.parents[0]) && validHeritage(seed.heritage))) return false;
  if (!Array.isArray(buried) || buried.length > CACHE_LIMIT
    || !buried.every(p => point(p) && source(p.treeId) && validHeritage(p.heritage)
      && validTime(p.tick) && world.tick - p.tick < lifetime + ENVIRONMENT_INTERVAL
      && count(p.visits) && p.visits <= tileAt(world, p.x, p.y).visits)
    || new Set(buried.map(p => p.y * world.width + p.x)).size !== buried.length) return false;
  if (carry === null) return true;
  const g = world.outings?.guest;
  return g?.kind === 'squirrel' && carry?.since === g.since && source(carry.treeId)
    && validHeritage(carry.heritage) && buried.length < CACHE_LIMIT
    && Array.isArray(carry.path) && carry.path.length > 0 && carry.path.length <= 6
    && carry.path.every((p, i) => point(p) && distance(p, i ? carry.path[i - 1] : g) === 1);
}
