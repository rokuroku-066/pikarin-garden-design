import { TICKS_PER_DAY } from '../core/config.js';
import { actorName, actorView, NEARBY_RADIUS } from './actors.js';
import { recordEventAt } from './events.js';
import { dayInfo } from './time.js';
import { rememberMeeting, rendezvous, openMeetingPlace } from './gatherings.js';
import { distance, findPath, isWalkable, neighbors } from './spatial.js';

const activities = ['water', 'flower', 'bush', 'nest', 'butterfly', 'firefly', 'visit', 'stroll'];
const leisureKind = (world, kind) => activities.includes(kind) || (world.simulationVersion >= 60 && kind === 'puddle');
const HISTORY = 6;
const point = ({ x, y }) => ({ x, y });
const enabled = world => world.simulationVersion >= 57 && world.friends;
const actorById = (world, id) => world.characters.find(a => a.id === id);
const groupOf = (world, actor) => world.groups.find(g => g.id === actor.groupId);
const WAVE_STEP = 6, WAVE_LENGTH = 15;

export function initializeFriends(world) {
  world.friends = { links: [], recent: [], game: null, wave: [], nextPlay: 0, lastFestival: 0 };
}

// 途中の散歩や中断した追いかけっこは数えない。履歴がなければ従来の重み。
export function rememberLeisure(world, kind) {
  if (!enabled(world) || !world.actor || !leisureKind(world, kind)) return;
  const { recent } = world.friends;
  let row = recent.find(entry => entry.id === world.actor.id);
  if (!row) {
    row = { id: world.actor.id, history: [] };
    recent.push(row);
  }
  row.history.unshift({ kind, tick: world.tick });
  row.history.length = Math.min(row.history.length, HISTORY);
}

export function repetitionCost(world, kind) {
  if (!enabled(world) || !world.actor) return 0;
  const row = world.friends.recent.find(entry => entry.id === world.actor.id);
  if (!row) return 0;
  return row.history.reduce((sum, item, i) => item.kind !== kind ? sum
    : sum + (1 - i / HISTORY) * Math.max(0, 1 - (world.tick - item.tick) / (TICKS_PER_DAY / 2)), 0);
}

function meet(world) {
  const { characters, tick, friends } = world;
  for (let i = 0; i < characters.length; i++) {
    const a = characters[i];
    if (a.character.action === 'sleep') continue;
    for (let j = i + 1; j < characters.length; j++) {
      const b = characters[j];
      if (a.groupId !== b.groupId || b.character.action === 'sleep'
        || distance(a.character, b.character) > NEARBY_RADIUS) continue;
      let link = friends.links.find(pair => pair.a === a.id && pair.b === b.id);
      if (!link) {
        link = { a: a.id, b: b.id, times: 0, seen: tick };
        friends.links.push(link);
      }
      link.seen = tick;
      link.times++;
      rememberMeeting(world, link, a, b);
    }
  }
}

function closestBond(world, id) {
  const groupId = actorById(world, id)?.groupId;
  let best;
  for (const { a, b, times, seen } of world.friends.links) {
    if (times < 3 || (a !== id && b !== id)) continue;
    const other = a === id ? b : a;
    if (actorById(world, other)?.groupId !== groupId) continue;
    if (!best || times > best.times || (times === best.times && (seen > best.seen
      || (seen === best.seen && other < best.id)))) best = { id: other, times, seen };
  }
  return best;
}

export function bestFriend(world, id) {
  return enabled(world) ? closestBond(world, id)?.id ?? null : null;
}

// 参加者は探索の途中にいる手ぶらの子から選ぶ。誘い、生活維持、他の仕事を優先。
function free(world, actor, festival) {
  const { character: c, social: s } = actor;
  return c.intent === 'explore' && !c.carrying && c.hunger < 48 && c.energy >= 40
    && c.light >= (festival ? 40 : 48) && actor.stress < 0.4 && !s.task
    && !s.response && !s.seed && !s.packed && !s.fruit && s.invitationUntil <= world.tick
    && !groupOf(world, actor)?.split?.builders.includes(actor.id)
    && !world.outings?.trips?.some(t => t.id === actor.id) && !world.outings?.pauses?.some(p => p.id === actor.id);
}

function begin(world, kind, actors, targets) {
  const { tick, friends } = world;
  friends.game = { kind, ids: actors.map(a => a.id), targets, phase: 'go', turn: 0, start: tick, since: tick };
}

function abundant(world) {
  return world.population.foodPerHead >= 2 && world.flowers.filter(f => f.phase === 'bloom').length >= 3;
}

function gather(world, day) {
  if (world.friends.lastFestival === day || !abundant(world)) return;
  const candidates = world.characters.filter(a => free(world, a, true) && a.character.hunger < 45);
  for (const group of world.groups) {
    const home = world.nests.find(n => n.id === group.nestId);
    const actors = candidates.filter(a => a.groupId === group.id && distance(a.character, home) <= 10);
    if (actors.length < 2) continue;
    const places = neighbors(world, home.x, home.y);
    const targets = [], participants = [];
    for (const actor of actors) {
      const c = actor.character;
      places.sort((a, b) => distance(a, c) - distance(b, c));
      const index = places.findIndex(p => findPath(world, c, p)?.length <= 11);
      if (index < 0) continue;
      targets.push(places.splice(index, 1)[0]);
      participants.push(actor);
    }
    if (participants.length >= 2) {
      begin(world, 'festival', participants, targets);
      return;
    }
  }
}

// 逃げる子はまず数歩ぶん先の曲がり角まで走る。鬼はその足どりを追い、行き止まりでは休む。
function escape(world, chaser, runner) {
  let end = point(runner);
  const route = [end];
  for (let i = 0; i < 4; i++) {
    const steps = neighbors(world, end.x, end.y).filter(p => !route.some(q => !distance(p, q)));
    steps.sort((a, b) => distance(b, chaser) - distance(a, chaser));
    if (!steps.length) break;
    end = steps[0];
    route.push(end);
  }
  if (route.length < 3 || !findPath(world, chaser, end)) return null;
  return end;
}

function invite(world) {
  const freeActors = world.characters.filter(a => free(world, a, false) && !a.treasures.viewing);
  if (freeActors.length < 2) return;
  const plan = rendezvous(world, freeActors);
  if (plan) return begin(world, 'rendezvous', plan.actors, plan.targets);
  for (const a of freeActors) {
    const bond = closestBond(world, a.id);
    if (!bond || world.tick - bond.seen < 160) continue;
    const b = freeActors.find(item => item.id === bond.id);
    if (!b || distance(a.character, b.character) <= 1) continue;
    const places = neighbors(world, b.character.x, b.character.y);
    places.sort((p, q) => distance(a.character, p) - distance(a.character, q));
    const near = places.find(p => findPath(world, a.character, p)?.length <= 12);
    if (near) return begin(world, 'seek', [a, b], [near, point(b.character)]);
  }
  for (const a of freeActors) for (const b of freeActors) {
    if (a.id >= b.id || a.groupId !== b.groupId || distance(a.character, b.character) > NEARBY_RADIUS) continue;
    const goal = escape(world, a.character, b.character);
    if (goal) return begin(world, 'tag', [a, b], [point(b.character), goal]);
  }
}

// 庭ごとに同時に一場面まで。計算順にかかわらず全員が同じ開始時の位置を参照する。
export function planFriends(world) {
  if (!enabled(world) || world.friends.game || world.characters.length < 2 || world.weather === 'rain'
    || world.tick % 10) return;
  const { hour, minute, day } = dayInfo(world);
  if ((hour === 19 && minute >= 42) || (hour === 20 && minute < 18)) gather(world, day);
  else if (hour >= 6 && hour < 19 && world.tick >= world.friends.nextPlay) invite(world);
}

export function stepFriend(world, start, move) {
  const game = enabled(world) && world.friends.game;
  if (!game || !world.actor) return false;
  const i = game.ids.indexOf(world.actor.id);
  if (i < 0) return false;
  const c = world.character;
  if (game.phase === 'stop' || !free(world, world.actor, game.kind === 'festival') || world.weather === 'rain') {
    game.phase = 'stop';
    return false;
  }
  const goal = game.targets[i];
  if (world.tick === game.since || !c.target || distance(goal, c.target)) {
    if (!start(world, 'explore', goal)) {
      game.phase = 'stop';
      return false;
    }
  }
  if (c.path.length) move(world);
  else if (game.phase === 'hug' || game.phase === 'touch') {
    const partner = actorById(world, game.ids[1 - i]).character;
    c.facing = partner.x === c.x ? 'front' : partner.x > c.x ? 'right' : 'left';
  } else if (game.phase === 'launch') c.facing = 'front';
  return true;
}

function release(world, game) {
  for (const id of game.ids) {
    const c = actorById(world, id)?.character;
    if (c?.intent !== 'explore') continue;
    c.path = [];
    c.target = null;
    c.action = 'rest';
    c.actionTicks = 0;
  }
  world.friends.nextPlay = world.tick + 220;
  world.friends.game = null;
}

function pause(world, game, actors, phase) {
  game.phase = phase;
  game.since = world.tick;
  game.targets = actors.map(a => point(a.character));
}

function play(world, game) {
  const actors = game.ids.map(id => actorById(world, id));
  const festival = game.kind === 'festival';
  const apart = game.kind === 'rendezvous';
  const unavailable = actors.some((a, i) => !a || !free(world, a, festival)
    || (i > 0 && (a.groupId !== actors[0].groupId) !== apart));
  if (game.phase === 'stop' || world.weather === 'rain' || unavailable || world.tick - game.start >= 120
    || (!festival && dayInfo(world).phase === '夜')) return release(world, game);
  const elapsed = world.tick - game.since;
  const [a, b] = actors;
  if (game.phase === 'touch') {
    if (elapsed < 6) return;
    const goal = escape(world, b.character, a.character);
    if (!goal) return release(world, game);
    game.turn = 1;
    game.targets = [goal, point(a.character)];
    game.phase = 'go';
    game.since = world.tick;
    return;
  }
  if (game.phase !== 'go') {
    if (elapsed >= ({ hug: 16, rest: 16, launch: 42 })[game.phase]) release(world, game);
    return;
  }
  if (game.kind === 'tag') {
    const runner = actors[1 - game.turn].character;
    game.targets[game.turn] = point(runner);
    if (runner.path.length || distance(a.character, b.character) > 1) return;
    pause(world, game, actors, game.turn ? 'rest' : 'touch');
    if (game.turn) recordEventAt(actorView(world, a), 'tag', actorName(b.id) + 'と鬼ごっこ。交代で追いついたよ。', a.character);
    return;
  }
  if (actors.some((actor, i) => distance(actor.character, game.targets[i]))) return;
  if (festival) {
    if (dayInfo(world).phase !== '夜') return;
    if (!abundant(world)) return release(world, game);
    for (const actor of actors) actor.character.light--;
    world.friends.lastFestival = dayInfo(world).day;
    pause(world, game, actors, 'launch');
    recordEventAt(actorView(world, a), 'light-festival', actors.length + '匹で、夜空に光の玉を放ったよ。', a.character);
  } else {
    pause(world, game, actors, 'hug');
    if (apart) openMeetingPlace(world, a, b);
    recordEventAt(actorView(world, a), apart ? 'rendezvous' : 'reunion',
      (apart ? '前に一緒に過ごした場所で、' : '仲良しの') + actorName(b.id) + 'に会えたよ！', a.character);
  }
}

// 点灯時の距離で次の輪を決める。離れた相手や眠った子には伝わらない。
function ripple(world) {
  const { tick, friends, characters } = world;
  const awake = a => a.character.action !== 'sleep' && a.character.light > 0;
  if (!friends.wave.length) {
    if (tick % 180 || characters.length < 2) return;
    const ready = characters.filter(awake);
    const origin = ready.sort((a, b) => b.character.light - a.character.light)
      .find(a => ready.some(b => a !== b && a.groupId === b.groupId && distance(a.character, b.character) <= NEARBY_RADIUS));
    if (origin) friends.wave.push({ id: origin.id, tick });
    return;
  }
  const wave = friends.wave;
  if (tick - wave.at(-1).tick >= WAVE_LENGTH) {
    friends.wave = [];
    return;
  }
  if (tick - wave.at(-1).tick !== WAVE_STEP) return;
  const sources = wave.filter(p => tick - p.tick === WAVE_STEP).map(p => actorById(world, p.id)).filter(awake);
  for (const a of characters) {
    if (!awake(a) || wave.some(item => item.id === a.id)) continue;
    if (sources.some(b => a.groupId === b.groupId && distance(a.character, b.character) <= NEARBY_RADIUS)) {
      wave.push({ id: a.id, tick });
    }
  }
}

export function updateFriends(world) {
  if (!enabled(world)) return;
  const f = world.friends;
  if (world.population.history.at(-1)?.deathTick === world.tick) {
    f.links = f.links.filter(item => actorById(world, item.a) && actorById(world, item.b));
    f.recent = f.recent.filter(item => actorById(world, item.id));
    f.wave = f.wave.filter(item => actorById(world, item.id));
  }
  if (f.game) play(world, f.game);
  if (!(world.tick % 20)) meet(world);
  ripple(world);
}

export function friendScene(world, id) {
  if (!enabled(world)) return null;
  const { game, wave } = world.friends;
  const index = game?.ids.indexOf(id) ?? -1;
  if (index >= 0) {
    const { kind, phase, ids, turn } = game;
    const partnerId = ids[index ? 0 : 1];
    const partner = actorName(partnerId);
    if (kind === 'festival') {
      const joy = phase === 'launch';
      return { kind, priority: joy ? 5 : 3, joy, partnerId,
        caption: joy ? '夜空へ、みんなの光を放ったよ！' : '光のお祭りに集まっているよ' };
    }
    if (kind === 'tag') {
      const rest = phase === 'rest', chaser = index === turn;
      return { kind, priority: rest ? 2 : 4, rest, joy: !rest, partnerId, chaser,
        caption: rest ? partner + 'と鬼ごっこのあと、ひと休み'
          : phase === 'touch' ? 'つかまえた！　鬼を交代するよ'
          : partner + (chaser ? 'を追いかけているよ！' : 'から逃げているよ！') };
    }
    const joy = phase === 'hug';
    if (kind === 'rendezvous') return { kind: joy ? 'reunion' : 'seek', priority: 4, joy, partnerId,
      caption: partner + (joy ? 'と、いつもの場所で再会！' : 'と昔の場所で待ち合わせ') };
    return { kind: joy ? 'reunion' : 'seek', priority: joy ? 4 : 2, joy, partnerId,
      caption: '仲良しの' + partner + (joy ? 'に会えたよ！' : index ? 'を待っているよ' : 'に会いに行くよ') };
  }
  const flash = wave.find(p => p.id === id);
  if (!flash || world.tick - flash.tick >= WAVE_LENGTH || actorById(world, id)?.character.action === 'sleep') return null;
  return { kind: 'wave', priority: 1, caption: '仲間と光の呼び交わし', elapsed: world.tick - flash.tick,
    length: WAVE_LENGTH };
}

export function validateFriends(world) {
  if (world.simulationVersion < 57) return true;
  const f = world.friends;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const past = t => count(t) && t <= world.tick;
  const ids = new Set(world.characters.map(a => a.id));
  const unique = rows => Array.isArray(rows) && rows.length <= ids.size
    && rows.every(row => ids.has(row?.id)) && new Set(rows.map(r => r.id)).size === rows.length;
  if (!f || !count(f.nextPlay) || f.nextPlay > world.tick + 220 || !count(f.lastFestival)
    || f.lastFestival > dayInfo(world).day || !unique(f.recent) || !unique(f.wave)
    || !Array.isArray(f.links) || f.links.length > ids.size * (ids.size - 1) / 2) return false;
  const pairs = new Set();
  for (const link of f.links) {
    if (!ids.has(link?.a) || !ids.has(link.b) || link.a >= link.b
      || !past(link.seen) || !count(link.times) || !link.times || link.times > link.seen / 20) return false;
    pairs.add(link.a + '-' + link.b);
  }
  if (pairs.size !== f.links.length || !f.recent.every(r => Array.isArray(r.history)
    && r.history.length > 0 && r.history.length <= HISTORY && r.history.every((item, i) =>
      leisureKind(world, item?.kind) && past(item.tick) && (!i || item.tick < r.history[i - 1].tick)))) return false;
  if (!f.wave.every((p, i) => past(p.tick) && (!i || p.tick >= f.wave[i - 1].tick)
    && world.tick - p.tick < WAVE_STEP * 16 + WAVE_LENGTH)) return false;
  const g = f.game;
  if (g === null) return true;
  const phases = { tag: ['go', 'touch', 'rest'], seek: ['go', 'hug'], festival: ['go', 'launch'] };
  if (world.simulationVersion >= 64) phases.rendezvous = ['go', 'hug'];
  if (!g || !Object.hasOwn(phases, g.kind) || !phases[g.kind].includes(g.phase)
    || !past(g.start) || !past(g.since) || g.since < g.start || world.tick - g.start >= 120
    || ![0, 1].includes(g.turn) || (g.turn && g.kind !== 'tag') || (g.phase === 'rest' && !g.turn)
    || (g.phase === 'touch' && g.turn) || !Array.isArray(g.ids) || g.ids.length < 2
    || g.ids.length > (g.kind === 'festival' ? 4 : 2) || !g.ids.every(id => ids.has(id))
    || new Set(g.ids).size !== g.ids.length || !Array.isArray(g.targets) || g.targets.length !== g.ids.length) return false;
  if (!g.targets.every(p => count(p?.x) && count(p.y) && isWalkable(world, p.x, p.y))) return false;
  const first = actorById(world, g.ids[0]);
  if (g.kind === 'rendezvous') {
    const link = f.links.find(l => l.a === g.ids[0] && l.b === g.ids[1]);
    if (!link?.place || distance(link.place, g.targets[0]) || distance(g.targets[0], g.targets[1]) !== 1) return false;
  }
  return g.ids.every((id, i) => {
    const actor = actorById(world, id);
    const apart = i === 1 && g.kind === 'rendezvous';
    return (actor.groupId !== first.groupId) === apart && actor.character.intent === 'explore';
  });
}
