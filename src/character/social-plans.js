import { nextRandom } from '../core/random.js';
import { isClaimed } from '../simulation/actors.js';
import { addToBox, canPlant } from '../progression/lineage.js';
import { flowerSiteQuality } from '../simulation/ecology.js';
import { recordEvent } from '../simulation/events.js';
import { inheritHeritage, neutralHeritage } from '../simulation/heritage.js';
import { canRelocateTo } from '../simulation/homes.js';
import { enjoyOrnament, ornamentPlan } from '../simulation/ornaments.js';
import { distance, findPath, isWalkable, neighbors, tileAt } from '../simulation/spatial.js';
import { dayInfo, daylight } from '../simulation/time.js';
import { rememberLeisure } from '../simulation/friends.js';
import { completePlay, plantingPlace, PLAY_STEPS, react, rememberChoice } from './social.js';
import { detourFlowerAtStop, flowerAtStop, strollPath, strollPlan, strollStep } from './walks.js';

const PAUSE_TICKS = 12;
const point = ({ x, y }) => ({ x, y });
const byDistance = start => (a, b) => distance(a, start) - distance(b, start) || a.y - b.y || a.x - b.x;

function rollLight(world, previous) {
  const c = world.character;
  const spots = neighbors(world, c.x, c.y);
  const choices = spots.length > 1 && previous ? spots.filter(spot => distance(spot, previous) > 0) : spots;
  return choices.length ? choices[Math.floor(nextRandom(world) * choices.length)] : null;
}

function suitable(world, location, seed) {
  if (!canPlant(world, location)) return false;
  const tile = tileAt(world, location.x, location.y);
  return tile.wear < 0.5 && tile.moisture >= 0.18 && tile.fertility >= 0.2 && tile.shade <= 0.75
    && flowerSiteQuality(tile, seed.kind, seed.heritage) > 0.18;
}

// 道の上は避け、道に沿った花の列の両端を探す。
function plantingSites(world) {
  const { learned } = world.social, c = world.character;
  const sites = [];
  if (learned.path.length >= 3) {
    const row = world.flowers.filter(f => f.phase === 'bloom' && plantingPlace(world, f) === 'path');
    for (const end of row) {
      if (distance(c, end) > 6) continue;
      for (const other of row) {
        if (distance(end, other) !== 1) continue;
        const site = { x: 2 * end.x - other.x, y: 2 * end.y - other.y };
        if (canPlant(world, site) && plantingPlace(world, site) === 'path') sites.push(site);
      }
    }
  }
  if (learned.shore.length >= 3 || learned.home.length >= 3) {
    for (let y = c.y - 5; y <= c.y + 5; y++) for (let x = c.x - 5; x <= c.x + 5; x++) {
      const site = { x, y };
      if (distance(c, site) > 5 || !canPlant(world, site)) continue;
      const place = plantingPlace(world, site);
      if ((place === 'home' || place === 'shore') && learned[place].length >= 3) sites.push(site);
    }
  }
  return sites.sort(byDistance(c));
}

function plantingPlan(world) {
  const s = world.social, c = world.character;
  if (!Object.values(s.learned).some(list => list.length >= 3)) return null;
  const seeds = world.flowerSeeds.filter(seed => seed.flight === 0 && !seed.plantedBy
    && distance(c, seed) <= 7).sort(byDistance(c));
  if (!seeds.length) return null;
  const sites = plantingSites(world);
  for (const seed of seeds) {
    if (world.characters?.some(a => a.social.task?.seedId === seed.id)) continue;
    const site = sites.find(p => suitable(world, p, seed) && findPath(world, seed, p));
    if (site && findPath(world, c, seed)) return { kind: 'pick', seedId: seed.id, target: point(seed), site };
  }
  return null;
}

function chase(world, night) {
  const c = world.character;
  const creatures = night ? world.fireflies : world.butterflies;
  for (const creature of creatures ?? []) {
    if (creature.phase === 'leave' || creature.phase === 'fade' || distance(c, creature) > 6) continue;
    const near = { x: Math.round(creature.x), y: Math.round(creature.y) };
    const target = [near, ...neighbors(world, near.x, near.y)].find(p => isWalkable(world, p.x, p.y));
    if (target) return { kind: night ? 'firefly' : 'butterfly', target, id: creature.id };
  }
  return null;
}

export function socialCandidates(world, night = false) {
  const c = world.character, s = world.social, plans = [];
  if (!s || c.carrying || world.weather === 'rain') return plans;
  const day = dayInfo(world).day;
  const offer = (task, interest = 0) => {
    if (!task) return;
    const favorite = s.choices.find(item => item.kind === task.kind);
    const familiar = tileAt(world, task.target.x, task.target.y).visits > 0;
    const personality = world.config.personality;
    const preference = (personality === 'curious' && !familiar) || (personality === 'cautious' && familiar);
    const score = interest + nextRandom(world) * 2 + (preference ? 0.35 : 0)
      + Math.min(0.3, (favorite?.count ?? 0) * 0.03) - (s.lastChoice === task.kind ? 0.5 : 0)
      - distance(c, task.target) * 0.12;
    plans.push({ ...task.target, kind: 'social', task, score });
  };
  offer(chase(world, night), 0.45);
  if (night) return plans;
  if (s.invitationUntil > world.tick) {
    const target = rollLight(world);
    if (target) offer({ kind: 'play', target, previous: point(c), remaining: PLAY_STEPS }, 3.5);
  } else if (s.history.play.days >= 3 && s.lastInvite !== day) {
    offer({ kind: 'invite', target: point(c) }, 1.8);
  }
  offer(plantingPlan(world), 2.6);
  if (s.history.gift.days >= 3 && s.lastReturn < s.history.gift.lastDay && distance(c, world.nest) <= 8) {
    const choices = world.trees.filter(tree => !tree.dormant && tree.fruit >= 2 && distance(tree, c) <= 6
      && !isClaimed(world, 'forage', tree) && !isClaimed(world, 'stockForage', tree)
      && !world.characters?.some(a => a.social.task?.kind === 'return' && a.social.task.id === tree.id));
    const chosen = s.choices.filter(item => item.kind === 'tree' && choices.some(tree => tree.id === item.id))
      .sort((a, b) => b.count - a.count)[0];
    const tree = choices.find(item => item.id === chosen?.id) ?? choices[0];
    if (tree) offer({ kind: 'return', target: point(tree), id: tree.id }, 1.6);
  }
  const discovery = s.discovery;
  if (discovery && distance(discovery, c) <= 5) {
    const flower = world.flowers.find(f => f.id === discovery.flowerId && f.phase === 'bloom');
    if (flower) offer({ kind: 'report', target: point(flower), id: flower.id }, 1.5);
    else s.discovery = null;
  }
  for (const target of [s.rest, s.lastVisit]) {
    if (target && distance(c, target) > 0 && distance(c, target) <= 8) {
      offer({ kind: 'visit', target: point(target) }, 0.4);
    }
  }
  if (s.invitationUntil <= world.tick) {
    offer(strollPlan(world), 1.1);
    offer(ornamentPlan(world), 1.1);
  }
  return plans;
}

export function startSocial(world, task, start) {
  const path = task.kind === 'stroll' ? strollPath(world, task) : undefined;
  if (path === null || !start(world, 'social', task.target, path)) return false;
  const s = world.social;
  s.task = task;
  if (task.kind === 'play') s.invitationUntil = 0;
  if (task.kind !== 'pack') world.character.lastLeisureTick = world.tick;
  return true;
}

export function startMove(world, destination, start) {
  const s = world.social;
  if (s?.decoration && !s.packed && distance(world.character, world.nest) > 0) {
    if (!findPath(world, world.nest, destination)) return false;
    return startSocial(world, { kind: 'pack', target: point(world.nest), site: point(destination) }, start);
  }
  if (!start(world, 'relocate', destination)) return false;
  if (s?.decoration) s.packed = true;
  return true;
}

function redirect(world, site, start) {
  const seed = world.social.seed;
  const choices = [site, ...neighbors(world, site.x, site.y)];
  for (const candidate of choices) {
    if (!suitable(world, candidate, seed)) continue;
    for (const foot of neighbors(world, candidate.x, candidate.y).sort(byDistance(world.character))) {
      if (startSocial(world, { kind: 'plant', target: foot, site: candidate }, start)) return true;
    }
  }
  return false;
}

function finishSocial(world, finish) {
  const s = world.social, c = world.character;
  if (s.seed) {
    world.flowerSeeds.push({ ...s.seed, ...point(c) });
    s.seed = null;
  }
  if (s.fruit) {
    c.carrying = 'fruit';
    c.carryingFrom = point(s.fruit);
    c.fruitHeritage = s.fruit.heritage;
    s.fruit = null;
  }
  s.task = null;
  finish(c);
}

function lookAround(world, task) {
  const c = world.character;
  const flower = task.kind === 'stroll' && flowerAtStop(world);
  const viewing = task.kind === 'ornament' ? task : ornamentPlan(world, true);
  const subject = flower || viewing?.site;
  if (!subject) return;
  c.facing = subject.x > c.x ? 'right' : subject.x < c.x ? 'left'
    : subject.y > c.y ? 'front' : 'back';
  if (c.actionTicks < PAUSE_TICKS) return;
  if (flower) {
    if (detourFlowerAtStop(world)) {
      recordEvent(world, 'stroll-return', '回り道で見つけたお花、また見に来たよ。', { ...point(flower), flowerId: flower.id });
    }
  } else if (enjoyOrnament(world, viewing)) {
    rememberChoice(world, 'ornament', viewing.site);
  }
}

// 取りに行く途中の種はまだ地面のもの。掴んでから植えるまでは所持品だけに含める。
export function stepSocialTask(world, { start, move, finish, needsCare }) {
  const s = world.social, c = world.character, task = s.task;
  const nightWalk = task.kind === 'firefly' && c.energy >= 88 && c.hunger < 48 && world.weather !== 'rain';
  if ((needsCare(world) && !nightWalk) || (task.kind === 'stroll' && !daylight(world))) {
    finishSocial(world, finish);
    return;
  }
  if (task.kind === 'plant' && !suitable(world, task.site, s.seed)) {
    if (!redirect(world, task.site, start)) finishSocial(world, finish);
    return;
  }
  if (task.kind === 'pick' && !world.flowerSeeds.some(seed =>
    seed.id === task.seedId && seed.flight === 0 && !distance(seed, task.target))
    || task.kind === 'butterfly' && !world.butterflies.some(b => b.id === task.id && b.phase !== 'leave')
    || task.kind === 'firefly' && !world.fireflies.some(f => f.id === task.id && f.phase === 'glow')) {
    finishSocial(world, finish);
    return;
  }
  if (c.path.length) {
    if (task.kind === 'stroll') {
      if (!strollStep(world, task, move)) finishSocial(world, finish);
      return;
    }
    const next = c.path[0];
    if (!isWalkable(world, next.x, next.y)) {
      if (!startSocial(world, task, start)) finishSocial(world, finish);
    } else move(world);
    return;
  }
  if (task.kind === 'stroll' || task.kind === 'ornament') lookAround(world, task);
  if (c.actionTicks < PAUSE_TICKS) return;
  if (task.kind === 'ornament') {
    rememberLeisure(world, task.kind);
    s.lastChoice = task.kind;
    finishSocial(world, finish);
    return;
  }
  if (task.kind === 'stroll' && task.index === 0) {
    const next = { ...task, target: task.stops[1], index: 1, detour: null };
    if (!startSocial(world, next, start)) finishSocial(world, finish);
    return;
  }
  if (task.kind === 'play' && task.remaining > 1) {
    const target = rollLight(world, task.previous);
    if (!target || !startSocial(world, {
      kind: 'play', target, previous: point(c), remaining: task.remaining - 1,
    }, start)) finishSocial(world, finish);
    return;
  }
  const day = dayInfo(world).day;
  rememberLeisure(world, task.kind);
  s.lastChoice = task.kind;
  if (task.kind === 'stroll') {
    s.walks.lastDay = day;
    rememberChoice(world, 'stroll', c);
    const [first, second] = task.stops;
    const label = p => '（' + (p.x + 1) + ', ' + (p.y + 1) + '）';
    recordEvent(world, 'stroll', label(first) + 'と' + label(second) + 'に寄り道してきたよ。', point(c));
  } else if (task.kind === 'pick') {
    const index = world.flowerSeeds.findIndex(seed => seed.id === task.seedId);
    [s.seed] = world.flowerSeeds.splice(index, 1);
    delete s.seed.journey;
    if (redirect(world, task.site, start)) return;
  } else if (task.kind === 'plant') {
    const seed = { ...s.seed, ...task.site, age: 0, flight: 0, plantedBy: 'pikarin' };
    world.flowerSeeds.push(seed);
    s.planted.push(seed.id);
    s.seed = null;
    recordEvent(world, 'plant', '落ちていた種を拾ってまいた。', { ...task.site, parents: seed.parents ?? [] });
  } else if (task.kind === 'pack') {
    if (canRelocateTo(world, task.site) && start(world, 'relocate', task.site)) {
      s.packed = true;
      s.task = null;
      return;
    }
  } else if (task.kind === 'return') {
    const tree = world.trees.find(item => item.id === task.id && !item.dormant && item.fruit >= 2);
    if (tree && startSocial(world, { kind: 'deliver', target: point(world.nest) }, start)) {
      tree.fruit -= 1;
      world.stats.fruitHarvested += 1;
      s.fruit = { ...point(tree), id: tree.id, heritage: { ...(tree.heritage ?? neutralHeritage()) } };
      rememberChoice(world, 'tree', tree);
      return;
    }
  } else if (task.kind === 'deliver') {
    const treeId = s.fruit.id;
    addToBox(world, { heritage: inheritHeritage(world, s.fruit), parents: [treeId] }, 'tree');
    s.fruit = null;
    s.lastReturn = day;
    world.progress.saveTick = world.tick;
    react(world, 'return-gift');
    recordEvent(world, 'return-gift', 'お返しに木の実を届けたよ。種は種箱へ。', {
      ...point(c), treeId, important: true, photo: true,
    });
  } else if (task.kind === 'report') {
    const flower = world.flowers.find(f => f.id === task.id && f.phase === 'bloom');
    if (flower) {
      s.report = { ...point(flower), flowerId: flower.id, type: 'bloom' };
      react(world, 'notice');
      recordEvent(world, 'report', 'ここにお花が咲いたよ！', { ...point(flower), flowerId: flower.id });
    }
    s.discovery = null;
  } else if (task.kind === 'invite') {
    react(world, 'invite', 32);
    recordEvent(world, 'invite', '光をころがして、遊びに誘ってくれた。', { ...point(c), important: !s.lastInvite });
    s.lastInvite = day;
  } else if (task.kind === 'visit') {
    recordEvent(world, 'visit', s.rest && !distance(c, s.rest) ? '前のおうちでひと休み。' : '一緒に遊んだ場所に来たよ。', point(c));
  } else {
    const text = { play: '一緒に光を追いかけたよ。', butterfly: '蝶を追いかけた。', firefly: '蛍を追いかけた。' };
    completePlay(world, task.kind);
    const event = task.kind === 'firefly' ? 'chase-firefly' : task.kind;
    recordEvent(world, event, text[task.kind], { ...point(c), important: task.kind === 'play' && s.history.play.total === '1' });
  }
  finishSocial(world, finish);
}
