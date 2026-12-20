import { LEAF_BUNDLE } from '../character/plant-leaves.js';
import { actorName, stageOf, ADULT_AGE, ELDER_AGE } from './actors.js';
import { recordEvent } from './events.js';
import { materialProfile, mixMaterial } from './heritage.js';
import { returnNestMaterials, updateNestComfort } from './homes.js';
import { surfaceWater } from './hydrology.js';
import { baseNestMaterials } from './nest-furnishing.js';
import { distance, findPath, fixtureAt, isWalkable, tileAt } from './spatial.js';
import { daylight, dayInfo } from './time.js';

export const BUILDINGS = Object.freeze({ arch: '花のアーチ', lodge: '丸太の秘密基地', lookout: '水辺の展望台' });
const PARTS = ['土台', '葉かざり', '骨組み', '仕上げ'];
export const ADDITIONS = Object.freeze(['縁台', '葉のひさし', '紋飾り']);
const WORK_TICKS = 8;
const WORK = ['の土台を作る', 'に葉を飾る', 'の骨組みを組む', 'を仕上げる'];
const kindOf = step => step % 2 ? 'leaf' : 'twig';
const fieldOf = kind => kind === 'twig' ? 'twigs' : 'leaves';
const point = ({ x, y }) => ({ x, y });
const dayAt = tick => dayInfo({ tick }).day;
const at = (a, b) => !!a && !!b && !distance(a, b);
const dry = (world, p) => surfaceWater(tileAt(world, p.x, p.y)) <= 0.22;

export function initializeSettlements(world) {
  if (world.simulationVersion >= 57) world.settlements = [];
}

export function construction(world, id) {
  return world.settlements?.find(site => site.builder === id) ?? null;
}

// 移転後の同じ群れや同じ場所の別の建物に、以前の完成記録を結び付けない。
export function completedBuilding(world, id) {
  for (const site of world.settlements ?? []) {
    if (site.parts.length !== PARTS.length) continue;
    const tick = site.parts.at(-1).tick;
    if (tick > world.tick || world.tick - tick >= 32) continue;
    const entry = world.records?.memories.findLast(e => e.type === 'settlement' && e.actorId === id
      && e.tick === tick && e.groupId === site.groupId && at(e, site));
    if (entry) return { site, caption: entry.text };
  }
  return null;
}

export function constructionCaption(world, id) {
  const site = construction(world, id);
  if (!site) return renovationCaption(world, id);
  const c = world.characters.find(actor => actor.id === id)?.character;
  const name = BUILDINGS[site.kind];
  const stage = site.parts.length;
  const action = c?.path.length ? (kindOf(stage) === 'twig' ? 'に小枝を運ぶ' : 'に葉を運ぶ') : WORK[stage];
  return name + action + '（' + (stage + 1) + '/4）';
}

export function constructionProgress(site) {
  const count = site.parts.length;
  if (site.renovator) return site.renovator.id + '号が' + ADDITIONS[nextAddition(site)]
    + (site.renovations.length < ADDITIONS.length ? 'を増築中' : 'を模様替え中');
  if (count === PARTS.length) return '完成！';
  return count + '/4　' + (site.builder ? site.builder + '号が' + PARTS[count] + 'の作業中'
    : '次は' + PARTS[count] + 'です');
}

// 何年経っても今の三箇所だけを保存する。次はまだない箇所か、最も古い箇所。
export function nextAddition(site) {
  return site.renovations.length < ADDITIONS.length ? site.renovations.length : site.renovations[0].slot;
}

export function renovationMaker(world, id) {
  return world.characters.find(a => a.id === id) ?? world.population.history.findLast(a => a.id === id);
}

export function renovationSite(world, id) {
  if (world.simulationVersion < 58 || !id) return null;
  return world.settlements?.find(site => {
    const last = site.renovations?.at(-1);
    return site.renovator?.id === id || last?.id === id && world.tick - last.tick < 32;
  });
}

export function renovationCaption(world, id) {
  const site = renovationSite(world, id);
  if (!site) return null;
  const name = BUILDINGS[site.kind];
  if (site.renovator?.id === id) return name + 'の' + ADDITIONS[nextAddition(site)]
    + (site.renovations.length < ADDITIONS.length ? 'を組んでいます' : 'を編み直しています');
  const last = site.renovations.at(-1);
  return name + 'の' + ADDITIONS[last.slot] + (last.remade ? 'を模様替えしたよ！' : 'ができたよ！');
}

function canDecorate(site, id) {
  const work = site.renovations;
  return work.length < ADDITIONS.length ? !work.some(r => r.id === id) : work.every(r => r.id < id);
}

function ready(world, site, actor, started) {
  if (!actor || actor.groupId !== site.groupId || stageOf(actor) !== 'adult') return false;
  const c = actor.character;
  return c.action === 'explore' && c.intent === 'explore' && !c.path.length && at(c, c.target)
    && c.actionTicks === world.tick - started + 1 && distance(c, site) <= 2
    && !c.carrying && !actor.social.task && !actor.social.fruit && !actor.social.seed && !actor.social.packed
    && !actor.treasures.viewing && !actor.treasures.carrying
    && c.hunger < 48 && c.energy >= 25 && c.light >= 40 && world.weather !== 'rain'
    && daylight(world) > 0 && dry(world, site) && dry(world, c)
    && !world.outings.trips.some(t => t.id === actor.id) && !world.friends.game?.ids.includes(actor.id)
    && canDecorate(site, actor.id);
}

function updateRenovation(world, site) {
  const work = site.renovations;
  const previous = work.at(-1)?.tick ?? site.parts.at(-1).tick;
  if (dayAt(previous) === dayAt(world.tick)) return;
  const job = site.renovator;
  if (!job) {
    const actor = world.characters.find(a => ready(world, site, a, world.tick));
    if (actor) site.renovator = { id: actor.id, since: world.tick };
    return;
  }
  const maker = world.characters.find(a => a.id === job.id);
  if (!ready(world, site, maker, job.since)) {
    site.renovator = null;
    return;
  }
  if (world.tick - job.since + 1 < WORK_TICKS) return;
  const slot = nextAddition(site), remade = work.length === ADDITIONS.length;
  if (remade) work.shift();
  work.push({ slot, id: maker.id, tick: world.tick, remade });
  site.renovator = null;
  recordEvent(world, 'renovation', actorName(maker.id) + 'が' + BUILDINGS[site.kind] + 'の'
    + ADDITIONS[slot] + (remade ? 'を編み直した。' : 'を作り足した。'),
    { ...point(site), groupId: site.groupId, actorId: maker.id });
}

function validRenovations(world, site, lastDay) {
  const { renovations: work, renovator: job } = site;
  if (world.simulationVersion < 58) return work === undefined && job === undefined;
  if (!Array.isArray(work) || work.length > ADDITIONS.length) return false;
  if (site.parts.length < PARTS.length) return !work.length && job === null;
  // 先頭の増築が順に押し出されるので、未交換の箇所は交換した数から始まる。
  const replacements = work.filter(part => part?.remade).length;
  if (work.length && replacements < ADDITIONS.length && work[0]?.slot !== replacements) return false;
  const adultDuring = (actor, start, end) => {
    const first = actor.bornTick + (actor.origin === 'birth' ? ADULT_AGE : 0);
    return start >= first && end < first + ELDER_AGE - ADULT_AGE;
  };
  const makers = new Set();
  let remade = false;
  for (const [i, part] of work.entries()) {
    const actor = renovationMaker(world, part?.id);
    if (!actor || makers.has(actor.id) || !Number.isSafeInteger(part.tick)
      || dayAt(part.tick) <= lastDay || part.tick > world.tick || part.tick >= actor.deathTick
      || typeof part.remade !== 'boolean' || (remade && !part.remade)
      || (part.remade && (work.length < ADDITIONS.length || [...makers].some(id => id > actor.id)))
      || !Number.isInteger(part.slot) || !ADDITIONS[part.slot]
      || (i && part.slot !== (work[i - 1].slot + 1) % ADDITIONS.length)) return false;
    if (!adultDuring(actor, part.tick - WORK_TICKS + 1, part.tick)) return false;
    lastDay = dayAt(part.tick);
    remade = part.remade;
    makers.add(actor.id);
  }
  if (job === null) return true;
  const maker = world.characters.find(a => a.id === job?.id);
  return Number.isSafeInteger(job?.since) && job.since <= world.tick
    && world.tick - job.since < WORK_TICKS - 1 && dayAt(job.since) > lastDay
    && ready(world, site, maker, job.since) && adultDuring(maker, job.since, world.tick);
}

// 岸や花、木が身近なほど選びやすく、条件が近ければ先客と異なる建物を選ぶ。
function design(world, nest) {
  const near = p => Math.max(0, 7 - distance(nest, p));
  let shore = 0;
  for (let y = nest.y - 6; y <= nest.y + 6; y++) for (let x = nest.x - 6; x <= nest.x + 6; x++) {
    if (tileAt(world, x, y)?.shore) shore = Math.max(shore, near({ x, y }));
  }
  const styles = [
    { kind: 'lookout', score: shore * 5 },
    { kind: 'arch', score: world.flowers.reduce((sum, f) => sum + (f.phase === 'bloom' ? 2 : 1) * near(f), 0) / 8 },
    { kind: 'lodge', score: 1 + world.trees.reduce((sum, t) => sum + near(t) * t.growth * 2, 0) },
  ];
  for (const style of styles) {
    style.score /= 1 + 2 * world.settlements.filter(site => site.kind === style.kind).length;
  }
  return styles.sort((a, b) => b.score - a.score)[0].kind;
}

function occupied(world, p) {
  return tileAt(world, p.x, p.y).stone || [world.nests, world.abandonedNests, world.ornaments, world.foodCaches,
    world.trees, world.flowers, world.bushes].some(list => list.some(item => at(item, p)));
}

// 先の世代にも形を残せるよう、ほかの建物・寝床・根元とは間隔を取る。
function selectSite(world) {
  const { nest } = world;
  const spots = [];
  for (let y = nest.y - 5; y <= nest.y + 5; y++) for (let x = nest.x - 5; x <= nest.x + 5; x++) {
    const p = { x, y };
    if (distance(nest, p) < 3 || distance(nest, p) > 5 || !isWalkable(world, x, y)
      || !dry(world, p) || occupied(world, p) || fixtureAt(world, p)
      || world.nests.some(n => distance(n, p) < 3)
      || world.settlements.some(site => distance(site, p) < 4)
      || world.groups.some(g => at(g.split, p))
      || world.seeds.some(seed => at(seed, p)) || world.flowerSeeds.some(seed => !seed.flight && at(seed, p))) continue;
    const tile = tileAt(world, x, y);
    const room = Math.min(4, ...world.trees.map(t => distance(t, p)), ...world.bushes.map(b => distance(b, p)));
    // 寝床の左右に余白があれば、屋根が並んで見える位置を優先する。
    const score = room + Math.abs(x - nest.x) * 0.8 - tile.shade - surfaceWater(tile);
    spots.push({ p, score });
  }
  return spots.sort((a, b) => b.score - a.score).find(({ p }) => findPath(world, nest, p))?.p;
}

// 寝床の敷面に余った材料だけを使う。枕や屋根を解体して持ち出さない。
export function tryConstruction(world, start) {
  const { actor, group, character: c, nest, settlements } = world;
  if (world.simulationVersion < 57 || !actor || stageOf(actor) !== 'adult' || group.split || c.carrying
    || c.hunger >= 40 || c.energy < 45 || c.light < 50 || world.weather === 'rain' || !daylight(world)
    || distance(c, nest) > 8 || world.social.task || world.social.invitationUntil > world.tick) return false;
  // 採食先を見失っている間は、補修後の余りも寝床に残す。
  if (!group.foodMemory.length && !c.memory.some(m => m.fruit >= 1)
    && !world.foodCaches.some(cache => distance(c, cache) <= 8)) return false;
  let site = settlements.find(s => s.groupId === group.id);
  if (site && (site.builder || site.parts.length === PARTS.length || !dry(world, site) || !at(site.home, nest)
    || (site.parts.length && dayAt(site.parts.at(-1).tick) === dayAt(world.tick)))) return false;
  const kind = kindOf(site?.parts.length ?? 0);
  const field = fieldOf(kind);
  if (baseNestMaterials(nest)[field] < LEAF_BUNDLE + (kind === 'twig' ? 0.32 : 0.48)) return false;
  const target = site ?? selectSite(world);
  if (!target) return false;
  if (distance(c, nest)) return start(world, 'explore', nest);
  if (!start(world, 'build', target)) return false;
  if (!site) {
    site = { ...point(target), home: point(nest), groupId: group.id, kind: design(world, nest),
      parts: [], materialTraits: materialProfile() };
    if (world.simulationVersion >= 58) Object.assign(site, { renovations: [], renovator: null });
    settlements.push(site);
  }
  site.builder = actor.id;
  nest[field] -= LEAF_BUNDLE;
  c.carrying = c.materialKind = kind;
  c.carryingFrom = point(nest);
  c.carriedTraits = materialProfile(nest);
  updateNestComfort(world);
  return true;
}

function underway(site, actor) {
  const c = actor?.character;
  return actor?.groupId === site.groupId && c.intent === 'build' && at(c.target, site)
    && (c.path.length ? c.action === 'walk' && at(c.path.at(-1), site) : c.action === 'build' && at(c, site))
    && at(c.carryingFrom, site.home) && c.carrying === kindOf(site.parts.length)
    && c.materialKind === c.carrying && !!c.carriedTraits;
}

export function deliverConstruction(world) {
  const site = construction(world, world.actor?.id);
  if (!site || !underway(site, world.actor)) return false;
  const c = world.character;
  if (c.path.length || !at(c, site)) return false;
  if (dry(world, site)) {
    const i = site.parts.length;
    mixMaterial(site, c.carrying, LEAF_BUNDLE, Math.floor(i / 2) * LEAF_BUNDLE, c.carriedTraits);
    site.parts.push({ tick: world.tick });
    const name = BUILDINGS[site.kind];
    const finished = site.parts.length === PARTS.length;
    recordEvent(world, 'settlement', actorName(site.builder) + 'が' + (finished
      ? name + 'を完成させた！' : name + 'の' + PARTS[i] + 'を作った。'), {
      ...point(site), groupId: site.groupId, important: finished,
    });
  } else {
    returnNestMaterials(world, { ...point(site), twigs: 0, leaves: 0,
      [fieldOf(c.carrying)]: LEAF_BUNDLE, materialTraits: c.carriedTraits });
  }
  site.builder = null;
  c.carrying = c.materialKind = c.carryingFrom = c.carriedTraits = null;
  return true;
}

// 手元の束は通常の建築中断・死亡処理が精算する。ここでは現地に届いた分だけを扱う。
export function updateSettlements(world) {
  if (world.simulationVersion < 57) return;
  for (let i = world.settlements.length - 1; i >= 0; i--) {
    const site = world.settlements[i];
    const home = world.nests.find(n => n.id === site.groupId);
    if (site.builder && !underway(site, world.characters.find(a => a.id === site.builder))) site.builder = null;
    if (at(home, site.home) && (site.parts.length || site.builder)) {
      if (world.simulationVersion >= 58 && site.parts.length === PARTS.length) updateRenovation(world, site);
      continue;
    }
    if (site.parts.length) returnNestMaterials(world, {
      ...point(site), materialTraits: site.materialTraits,
      twigs: Math.ceil(site.parts.length / 2) * LEAF_BUNDLE, leaves: Math.floor(site.parts.length / 2) * LEAF_BUNDLE,
    });
    world.settlements.splice(i, 1);
  }
}

export function validateSettlements(world) {
  if (world.simulationVersion < 57) return true;
  const sites = world.settlements;
  if (!Array.isArray(sites) || sites.length > world.groups.length) return false;
  const level = n => Number.isFinite(n) && n >= 0 && n <= 1;
  const land = p => Number.isInteger(p?.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
  const seen = new Set();
  return sites.every(site => {
    if (!land(site) || !land(site.home) || occupied(world, site) || seen.has(site.groupId)
      || !world.nests.some(n => n.id === site.groupId && at(n, site.home))
      || distance(site, site.home) < 3 || distance(site, site.home) > 5
      || sites.some(other => other !== site && at(other, site))
      || typeof site.kind !== 'string' || !Object.hasOwn(BUILDINGS, site.kind)
      || !level(site.materialTraits?.leafWidth) || !level(site.materialTraits.branchSpread)
      || !Array.isArray(site.parts) || site.parts.length > PARTS.length) return false;
    seen.add(site.groupId);
    let lastDay = 0;
    for (const part of site.parts) {
      if (!Number.isSafeInteger(part?.tick) || part.tick < 0 || part.tick > world.tick
        || dayAt(part.tick) <= lastDay) return false;
      lastDay = dayAt(part.tick);
    }
    if (!validRenovations(world, site, lastDay)) return false;
    if (site.builder === null) return site.parts.length > 0
      && !world.characters.some(a => a.groupId === site.groupId
        && a.character.intent === 'build' && at(a.character.target, site));
    const actor = world.characters.find(a => a.id === site.builder);
    return !!actor && site.parts.length < PARTS.length && lastDay < dayAt(world.tick)
      && underway(site, actor);
  });
}
