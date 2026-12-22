import { hashString } from '../core/random.js';
import { gardenWind } from './dispersal.js';
import { dayInfo, seasonInfo } from './time.js';
import { actorView } from './actors.js';
import { distance, isWalkable, neighbors, tileAt } from './spatial.js';
import { recordEventAt } from './events.js';
import { frogHabitat } from './coevolution.js';
import { returnSite, startSquirrelTrip, squirrelStep } from './squirrels.js';

export const guests = { frog: 'カエル', snail: 'カタツムリ', squirrel: 'リス' };
const mishaps = { slip: 'おっと、つるん！', roll: 'ころころ転がる実を追いかけています', snag: '枝が引っかかったよ。よいしょ！' };
const pos = ({ x, y }) => ({ x, y });

export function initializeOutings(world) {
  world.outings = { guest: null, trips: [], pauses: [], memories: [] };
}

function arrive(world) {
  const season = seasonInfo(world);
  const rain = world.weather === 'rain';
  if (season.key === 'winter' || (dayInfo(world).phase === '夜' && !rain)) return null;
  const h = hashString(world.config.seed + ':guest:' + world.tick);
  const richShore = world.simulationVersion >= 64 && !rain && h % 4 === 0
    && world.tiles.some((cell, i) => cell.shore && frogHabitat(world, { x: i % world.width, y: Math.floor(i / world.width) }) >= 4);
  const kind = rain ? 'snail' : season.temperature >= 13 && (h % 2 || richShore) ? 'frog' : 'squirrel';
  const sites = [];
  if (kind === 'squirrel') {
    const cache = returnSite(world);
    if (cache) sites.push(...neighbors(world, cache.x, cache.y));
    else for (const t of world.trees) if (t.fruit >= 1) sites.push(...neighbors(world, t.x, t.y));
  } else {
    for (const [i, cell] of world.tiles.entries()) {
      if (cell.terrain === 'land' && (kind === 'frog' ? cell.shore : cell.moisture > .48 && cell.grass > .25)) {
        const p = { x: i % world.width, y: Math.floor(i / world.width) };
        const weight = kind === 'frog' && world.simulationVersion >= 64 ? frogHabitat(world, p) : 1;
        for (let j = 0; j < weight; j++) sites.push(p);
      }
    }
  }
  if (!sites.length) return null;
  const near = sites.filter(p => world.characters.some(a => distance(a.character, p) <= 7));
  const choices = near.length ? near : sites;
  const point = choices[(h >>> 4) % choices.length];
  return { kind, ...pos(point), from: pos(point), since: world.tick, moved: world.tick };
}

export function updateGuest(world) {
  const state = world.outings;
  const g = state.guest;
  if (!g) {
    if (world.tick % 400 === 68) state.guest = arrive(world);
    if (state.guest?.kind === 'squirrel' && world.simulationVersion >= 64) startSquirrelTrip(world, state.guest);
    return;
  }
  const age = world.tick - g.since;
  if (age >= 248) {
    if (world.simulationVersion >= 64) world.landscape.carry = null;
    state.guest = null;
    return;
  }
  // 観察中はじっとして、別の子が来るまで待つ。
  if (age % (g.kind === 'snail' ? 52 : 28) || state.trips.some(t => t.kind === g.kind)) return;
  const choices = neighbors(world, g.x, g.y).filter(p => g.kind !== 'frog' || tileAt(world, p.x, p.y).shore);
  if (!choices.length) return;
  const planned = world.simulationVersion >= 64 && g.kind === 'squirrel' ? squirrelStep(world, g) : null;
  const next = planned ?? choices[hashString(world.config.seed + ':hop:' + world.tick) % choices.length];
  Object.assign(g, { from: pos(g), ...next, moved: world.tick });
}

function memory(world, id) {
  const list = world.outings.memories;
  let entry = list.find(item => item.id === id);
  if (!entry) {
    entry = { id, met: {}, lastWind: null, lastPause: null };
    list.push(entry);
  }
  return entry;
}

export function tryEncounter(world, start) {
  const { actor, character: c, outings: state } = world;
  const id = actor.id;
  const m = memory(world, id);
  const g = state.guest;
  if (g && m.met[g.kind] !== g.since && distance(c, g) <= 8 && world.tick - g.since < 206) {
    const near = neighbors(world, g.x, g.y).flatMap(p => neighbors(world, p.x, p.y))
      .filter(p => distance(p, g) === 2).sort((a, b) => distance(c, a) - distance(c, b));
    for (const p of near) {
      if (!start(world, 'explore', p)) continue;
      state.trips.push({ id, kind: g.kind, since: world.tick, to: pos(p), again: m.met[g.kind] != null });
      return true;
    }
  }
  if (!c.lastDecisionTick || m.lastWind != null && world.tick - m.lastWind < 700) return false;
  const { dx, dy, strength } = gardenWind(world).at(c.x, c.y);
  if (strength < .30 || tileAt(world, c.x, c.y).grass < .2) return false;
  const length = strength > .37 ? 7 : 5;
  const path = [];
  for (let i = 1; i <= length; i++) {
    const p = { x: c.x + dx * i, y: c.y + dy * i };
    if (!isWalkable(world, p.x, p.y)) break;
    path.push(p);
  }
  if (path.length < 2 || !start(world, 'explore', path.at(-1), path)) return false;
  m.lastWind = world.tick;
  const gift = world.social.decoration;
  const trip = { id, kind: 'wind', since: world.tick, from: pos(c), to: pos(path.at(-1)),
    caught: path.length === length && strength <= .37 };
  if (gift && !world.social.packed && distance(c, world.nest) <= 2) {
    trip.decorationId = gift.id;
    trip.caught = true;
  }
  state.trips.push(trip);
  return true;
}

function stumble(world, actor) {
  const c = actor.character;
  const next = c.path[0];
  if (!next || c.moveCooldown || c.hunger > 85 || c.energy < 15 || actor.social.task
    || !['explore', 'carry', 'build'].includes(c.intent)) return;
  const h = hashString(world.config.seed + ':step:' + actor.id + ':' + world.tick);
  const cell = tileAt(world, c.x, c.y);
  const kind = c.carrying === 'fruit' ? 'roll' : c.carrying === 'twig' ? 'snag'
    : !c.carrying && c.intent === 'explore' ? 'slip' : null;
  if (!kind || h % (kind === 'slip' ? cell.moisture > .65 ? 28 : 75 : 9)) return;
  const m = memory(world, actor.id);
  if (m.lastPause != null && world.tick - m.lastPause < 260) return;
  m.lastPause = world.tick;
  c.moveCooldown = 7;
  world.outings.pauses.push({ id: actor.id, kind, since: world.tick, from: pos(c), to: pos(next) });
}

export function finishOutings(world) {
  const state = world.outings;
  const resident = id => world.characters.find(a => a.id === id);
  state.memories = state.memories.filter(m => resident(m.id));
  state.pauses = state.pauses.filter(p => {
    const c = resident(p.id)?.character;
    return c?.path[0] && world.tick - p.since < 8 && !distance(c.path[0], p.to) && !distance(c, p.from);
  });
  state.trips = state.trips.filter(t => {
    const actor = resident(t.id);
    const c = actor?.character;
    if (!c?.target || c.intent !== 'explore' || distance(c.target, t.to) || c.lastDecisionTick !== t.since) return false;
    if (t.decorationId != null && t.decorationId !== actor.social.decoration?.id) return false;
    const g = state.guest;
    if (t.kind !== 'wind' && g?.kind !== t.kind || c.hunger >= 48 || c.energy < 25 || world.weather === 'rain') {
      c.path = [];
      c.target = null;
      c.action = 'rest';
      return false;
    }
    if (c.path.length || t.arrived != null) return true;
    t.arrived = world.tick;
    if (t.decorationId != null) {
      recordEventAt(actorView(world, actor), 'wind-gift', '風に飛ばされた花飾りをつかまえた！', c);
    } else if (t.kind !== 'wind') {
      const m = memory(world, actor.id);
      m.met[t.kind] = g.since;
      recordEventAt(actorView(world, actor), 'guest', guests[t.kind] + (t.again ? 'にまた会えた！' : 'を近くで見たよ。'), c);
    }
    return true;
  });
  for (const actor of world.characters) {
    const g = state.guest, c = actor.character;
    if (g && c.action === 'shelter' && c.actionTicks >= 12 && distance(c, g) <= 4) {
      const m = memory(world, actor.id);
      if (m.met[g.kind] !== g.since) {
        m.met[g.kind] = g.since;
        recordEventAt(actorView(world, actor), 'guest', '雨宿り中に' + guests[g.kind] + 'を見つけたよ。', c);
      }
    }
    if (!world.friends?.game?.ids.includes(actor.id) && !state.trips.some(t => t.id === actor.id)
      && !state.pauses.some(p => p.id === actor.id)) stumble(world, actor);
  }
}

export function outingScene(world, id) {
  const state = world.outings;
  if (world.simulationVersion < 57 || !state) return null;
  const p = state.pauses.find(item => item.id === id);
  if (p) {
    const age = world.tick - p.since;
    return { ...p, age, caption: age >= 5 && p.kind === 'slip' ? 'むくっ。見てた？' : mishaps[p.kind] };
  }
  const t = state.trips.find(item => item.id === id);
  const g = state.guest;
  if (!t && g) {
    const c = world.characters.find(actor => actor.id === id)?.character;
    if (c?.action === 'shelter' && c.actionTicks >= 12 && distance(c, g) <= 4
      && state.memories.some(m => m.id === id && m.met[g.kind] === g.since)) {
      return { kind: g.kind, arrived: world.tick, facing: g.x < c.x ? 'left' : 'right',
        caption: '雨宿りしながら' + guests[g.kind] + 'を眺めています' };
    }
  }
  if (!t) return null;
  const arrived = t.arrived != null;
  if (t.decorationId != null) {
    const gift = world.characters.find(a => a.id === id)?.social.decoration;
    if (gift?.id !== t.decorationId) return null;
    return { ...t, color: gift.color, caption: arrived ? '花飾り、つかまえた！' : '風にさらわれた花飾りを追いかけています' };
  }
  const caption = t.kind === 'wind' ? !arrived ? '風にさらわれた葉っぱを追いかけています'
    : t.caught ? '葉っぱ、つかまえた！' : '飛んでいく葉っぱを見送っています'
    : guests[t.kind] + (!arrived ? 'にそっと近づいています' : t.again ? 'と再会！' : 'とにらめっこ');
  return { ...t, age: world.tick - t.since, caption };
}

export function validateOutings(world) {
  const state = world.outings;
  const validTime = t => Number.isSafeInteger(t) && t >= 0 && t <= world.tick;
  const validPoint = p => p && Number.isInteger(p.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
  const unique = (items, valid) => Array.isArray(items) && items.length <= world.characters.length
    && new Set(items.map(m => m.id)).size === items.length
    && items.every(m => world.characters.some(a => m.id === a.id && valid(m, a.character)));
  if (!state) return false;
  const g = state.guest;
  return (g === null || g && Object.hasOwn(guests, g.kind) && validPoint(g) && validPoint(g.from)
    && distance(g, g.from) <= 1 && validTime(g.since) && validTime(g.moved) && g.moved >= g.since && world.tick - g.since < 248)
    && unique(state.memories, m => (m.lastWind === null || validTime(m.lastWind))
      && (m.lastPause === null || validTime(m.lastPause)) && m.met && !Array.isArray(m.met) && typeof m.met === 'object'
      && Object.entries(m.met).every(([kind, tick]) => Object.hasOwn(guests, kind) && validTime(tick)))
    && unique(state.trips, (t, c) => validTime(t.since) && c.lastDecisionTick === t.since && c.intent === 'explore'
      && validPoint(t.to) && c.target && !distance(t.to, c.target)
      && (c.path.length ? t.arrived == null : validTime(t.arrived) && t.arrived >= t.since && !distance(c, t.to))
      && (t.kind === 'wind' ? validPoint(t.from) && typeof t.caught === 'boolean'
        && (t.from.x === t.to.x || t.from.y === t.to.y) && distance(t.from, t.to) >= 2 && distance(t.from, t.to) <= 7
        && (t.decorationId === undefined || t.caught && Number.isSafeInteger(t.decorationId)
          && world.characters.find(a => a.id === t.id).social.decoration?.id === t.decorationId)
        : g && t.kind === g.kind && t.decorationId === undefined && typeof t.again === 'boolean'))
    && unique(state.pauses, (p, c) => validTime(p.since) && world.tick - p.since < 8
      && validPoint(p.from) && validPoint(p.to) && !distance(c, p.from) && c.path[0] && !distance(c.path[0], p.to)
      && Object.hasOwn(mishaps, p.kind) && c.carrying === ({ roll: 'fruit', snag: 'twig', slip: null })[p.kind]
      && !state.trips.some(t => t.id === p.id));
}
