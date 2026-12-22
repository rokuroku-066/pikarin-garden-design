import { TICKS_PER_DAY } from '../core/config.js';
import { recordEventAt } from './events.js';
import { distance, findPath, isWalkable, neighbors, tileAt } from './spatial.js';
import { surfaceWater } from './hydrology.js';

const MAX_SQUARES = 8;
export const USES = Object.freeze({ shelter: '雨宿り小屋', store: '貯蔵小屋', meeting: '寄り合い所' });
const dry = (world, p) => surfaceWater(tileAt(world, p.x, p.y)) < 0.28;
const point = ({ x, y }) => ({ x, y });
const complete = site => site.parts.length === 4;

// 最初に親しくなった時の足元を、別の群れで暮らし始めても覚えておく。
export function rememberMeeting(world, link, a, b) {
  if (world.simulationVersion < 64 || link.place || link.times < 3) return;
  const spot = [a.character, b.character].find(p => dry(world, p)
    && !world.nests.some(home => !distance(p, home)));
  if (spot) link.place = { ...point(spot), tick: world.tick };
}

export function rendezvous(world, available) {
  if (world.simulationVersion < 64) return null;
  const links = world.friends.links.filter(l => l.place && world.tick - (l.reunion ?? l.seen) >= 400)
    .sort((a, b) => (a.reunion ?? 0) - (b.reunion ?? 0) || b.times - a.times);
  for (const link of links) {
    const a = available.find(item => item.id === link.a), b = available.find(item => item.id === link.b);
    if (!a || !b || a.groupId === b.groupId || !dry(world, link.place)) continue;
    const p = point(link.place);
    if (distance(a.character, p) > 24 || distance(b.character, p) > 25
      || !(findPath(world, a.character, p)?.length <= 24)) continue;
    const q = neighbors(world, p.x, p.y).filter(place => dry(world, place))
      .sort((l, r) => distance(b.character, l) - distance(b.character, r))
      .find(place => findPath(world, b.character, place)?.length <= 24);
    if (q) return { actors: [a, b], targets: [p, q] };
  }
  return null;
}

export function openMeetingPlace(world, a, b) {
  const link = world.friends.links.find(l => l.a === a.id && l.b === b.id);
  link.reunion = world.tick;
  const squares = world.squares;
  const near = squares.find(p => distance(p, link.place) <= 2);
  if (near) {
    visitSquare(world, near, a.id);
    visitSquare(world, near, b.id);
    return;
  }
  if (squares.length === MAX_SQUARES) {
    squares.sort((l, r) => Number(l.open) - Number(r.open) || l.last - r.last);
    squares.shift();
  }
  squares.push({ ...point(link.place), founders: [a.id, b.id], since: world.tick, last: world.tick, open: false });
}

function visitSquare(world, square, id) {
  square.last = world.tick;
  if (square.open || square.founders.includes(id)) return;
  square.open = true;
  square.visitor = id;
  square.opened = world.tick;
  const [a, b] = square.founders;
  recordEventAt(world, 'square', a + '号と' + b + '号の待ち合わせ場所に' + id + '号も来て、広場になった。', square);
}

export function crowdAt(world, p) {
  return world.characters.reduce((count, a) => count + Number(a.character !== world.character
    && a.character.action !== 'sleep' && distance(a.character, p) <= 1), 0);
}

export function visitGathering(world, start) {
  const c = world.character;
  if (world.simulationVersion < 64 || !world.actor || c.hunger >= 42 || c.energy < 45
    || world.weather === 'rain' || c.carrying || world.tick % TICKS_PER_DAY >= 1300) return false;
  const places = [...world.squares, ...world.settlements.filter(s => s.usage?.kind === 'meeting')];
  const options = places.filter(p => distance(c, p) >= 3 && distance(c, p) <= (p.open ? 10 : 7)
    && dry(world, p) && crowdAt(world, p) < 3);
  if (!options.length || (Math.floor(world.tick / 80) + world.actor.id) % 4) return false;
  const cost = p => distance(c, p) + 3 * crowdAt(world, p);
  for (const p of options.sort((a, b) => cost(a) - cost(b))) {
    if (start(world, 'explore', p)) return true;
  }
  return false;
}

export function noteArrival(world, actor) {
  const c = actor.character;
  if (c.intent !== 'explore' || c.path.length) return;
  const square = world.squares.find(p => !distance(c, p));
  if (square) visitSquare(world, square, actor.id);
}

export function nearbyBuilding(world, p, range = 2) {
  if (world.simulationVersion < 64) return;
  return world.settlements?.find(s => complete(s) && distance(s, p) <= range);
}

export function rainRefuge(world) {
  if (world.simulationVersion < 64) return;
  const c = world.character;
  return world.settlements.filter(s => complete(s) && dry(world, s)
    && distance(s, c) <= (s.usage?.kind === 'shelter' ? 7 : 4))
    .sort((a, b) => distance(a, c) - distance(b, c))[0];
}

// 実を置けるのは既存の貯蔵候補だけ。建物へ近いほど日よけを利用しやすい。
export function stockCost(world, p) {
  if (world.simulationVersion < 64) return 0;
  const site = nearbyBuilding(world, p);
  return crowdAt(world, p) * 0.5 - (site ? (site.usage?.kind === 'store' ? 4 : 2) : 0);
}

export function useBuilding(world, site, kind) {
  if (!site) return;
  const usage = site.usage ??= { kind: null, history: [], recent: [] };
  const last = usage.recent.findLast(item => item.kind === kind);
  if (last && world.tick - last.tick < 200) return;
  usage.recent.push({ kind, tick: world.tick });
  if (usage.recent.length > 5) usage.recent.shift();
  if (usage.kind === kind || usage.recent.filter(item => item.kind === kind).length < 2) return;
  usage.kind = kind;
  usage.history.push({ kind, tick: world.tick });
  if (usage.history.length > 3) usage.history.shift();
  usage.recent = [];
  recordEventAt(world, 'building-use', '群れ' + site.groupId + 'の建物が' + USES[kind] + 'になった。', site);
}

export function updateGatherings(world) {
  if (world.tick % 20) return;
  world.squares = world.squares.filter(p => world.tick - p.last < (p.open ? 12 : 3) * TICKS_PER_DAY);
  for (const site of world.settlements) {
    if (!complete(site)) continue;
    let meeting = 0;
    for (const { character: c } of world.characters) {
      if (c.path.length || distance(c, site) > 2) continue;
      if (c.action === 'shelter' && c.actionTicks < 20 && world.weather === 'rain' && !distance(c, site)) {
        useBuilding(world, site, 'shelter');
      }
      if (c.action === 'explore' || c.action === 'social') meeting++;
    }
    if (meeting > 1) useBuilding(world, site, 'meeting');
  }
}

export function validGatherings(world) {
  const past = t => Number.isSafeInteger(t) && t >= 0 && t <= world.tick;
  const land = p => Number.isInteger(p?.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
  const known = (id, tick) => {
    const a = world.characters.find(c => c.id === id) ?? world.population.history.find(c => c.id === id);
    return a && a.bornTick <= tick && !(a.deathTick < tick);
  };
  const squares = world.squares;
  if (!Array.isArray(squares) || squares.length > MAX_SQUARES || !squares.every((p, i) => land(p)
    && squares.slice(0, i).every(q => distance(q, p) > 2) && past(p.last) && past(p.since) && p.last >= p.since
    && Array.isArray(p.founders) && p.founders.length === 2 && p.founders[0] < p.founders[1]
    && p.founders.every(id => known(id, p.since)) && typeof p.open === 'boolean'
    && (p.open ? past(p.opened) && p.opened >= p.since && p.opened <= p.last
      && known(p.visitor, p.opened) && !p.founders.includes(p.visitor) : p.visitor === undefined && p.opened === undefined))) return false;
  if (!world.friends.links.every(l => l.place === undefined ? l.reunion === undefined
    : l.times >= 3 && land(l.place) && past(l.place.tick) && l.place.tick <= l.seen
      && known(l.a, l.place.tick) && known(l.b, l.place.tick)
      && (l.reunion === undefined || past(l.reunion) && l.reunion >= l.place.tick))) return false;
  return world.settlements.every(site => {
    if (site.usage === undefined) return true;
    const use = site.usage;
    const valid = (list, max, since) => Array.isArray(list) && list.length <= max && list.every((item, i) =>
      typeof item?.kind === 'string' && Object.hasOwn(USES, item.kind) && past(item.tick)
      && item.tick >= (i ? list[i - 1].tick : since));
    return complete(site) && !!use && valid(use.history, 3, site.parts.at(-1).tick)
      && use.history.every((item, i) => !i || item.kind !== use.history[i - 1].kind)
      && use.kind === (use.history.at(-1)?.kind ?? null)
      && valid(use.recent, 5, use.history.at(-1)?.tick ?? site.parts.at(-1).tick)
      && use.recent.every((item, i) => use.recent.slice(0, i).every(earlier =>
        earlier.kind !== item.kind || (item.kind === use.kind && item.tick - earlier.tick >= 200)));
  });
}
