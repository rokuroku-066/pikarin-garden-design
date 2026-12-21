import { ENVIRONMENT_INTERVAL, MAX_FRUIT, TICKS_PER_DAY } from '../core/config.js';
import { LEAF_BUNDLE } from '../character/plant-leaves.js';
import { actorName, actorView, distanceToHome, stageOf } from './actors.js';
import { recordEvent } from './events.js';
import { materialProfile } from './heritage.js';
import { abandonNest, changeHome, neutralArchitecture, returnNestMaterials, updateNestComfort } from './homes.js';
import { surfaceWater } from './hydrology.js';
import { emptyFurnishings, removeNestMaterial } from './nest-furnishing.js';
import { distance, findPath, isWalkable, neighbors, fixtureAt, tileAt, tileIndex } from './spatial.js';
import { breedingWindow, floorWater, foodSources, MEALS_PER_DAY, nearbyStock, reserve } from './habitat.js';
import { competingHomes, foragingGain } from './foraging.js';
import { daylight } from './time.js';

const MEMORY_LIMIT = 24;
const LEGACY_CROWDED_SIZE = 5;
const CROWDED_TICKS = TICKS_PER_DAY / 8;
const MATERIALS = ['leaf', 'twig'];
const xy = ({ x, y }) => ({ x, y });

export function createGroup(id) {
  return { id, nestId: id, observedAt: null, foodMemory: [], crowdedTicks: 0, split: null };
}

// 見聞きした場所と実数だけを共有する。空の木を再訪した仲間の報告も反映する。
function reportFood(world, group, members) {
  const recent = new Map();
  for (const actor of members) {
    for (const memory of actor.character.memory) {
      if (world.tick - memory.lastSeen > TICKS_PER_DAY) continue;
      const key = memory.y * world.width + memory.x;
      const previous = recent.get(key);
      if (!previous || previous.lastSeen <= memory.lastSeen) recent.set(key, memory);
    }
  }
  group.foodMemory = Array.from(recent.values()).filter(item => item.fruit >= 1)
    .sort((a, b) => b.lastSeen - a.lastSeen || b.fruit - a.fruit)
    .slice(0, MEMORY_LIMIT).map(item => ({ ...item }));
}

export function sharedFood(world) {
  const memory = world.character.memory;
  if (!world.group?.foodMemory.length || world.characters.length === 1) return memory;
  const known = new Map(memory.map(item => [item.y * world.width + item.x, item]));
  for (const item of world.group.foodMemory) {
    const key = item.y * world.width + item.x;
    const seen = known.get(key);
    // 経路が見つからなかった個体が諦めても、ほかの仲間の記憶を消さない。
    if (!seen || seen.lastSeen < item.lastSeen) known.set(key, { ...item });
  }
  return Array.from(known.values());
}

function available(world, point) {
  const tile = tileAt(world, point.x, point.y);
  if (tile?.terrain !== 'land' || tile.stone || surfaceWater(tile) > 0.22
    || fixtureAt(world, point)) return false;
  if (world.simulationVersion >= 61) {
    if (!distanceToHome(world, point) || world.groups.some(g => g.split && g.split !== point
      && !distance(point, g.split))) return false;
  } else if (distanceToHome(world, point) < 6) return false;
  return ![world.trees, world.flowers, world.bushes, world.foodCaches, world.abandonedNests]
    .some(list => list.some(other => !distance(point, other)));
}

function legacySite(world, group, nest) {
  if (!group.foodMemory.length) return null;
  const choices = [];
  for (let y = nest.y - 12; y <= nest.y + 12; y++) for (let x = nest.x - 12; x <= nest.x + 12; x++) {
    const point = { x, y };
    if (distance(nest, point) > 12 || !available(world, point)
      || world.groups.some(g => g.split && distance(point, g.split) < 6)) continue;
    const tile = tileAt(world, x, y);
    if (tile.grass < 0.15 || tile.wear > 0.45) continue;
    const food = Math.min(...group.foodMemory.map(f => distance(point, f)));
    if (food > 7) continue;
    const crowd = world.characters.filter(a => distance(a.character, point) <= 4).length;
    let score = food + crowd * 2 + surfaceWater(tile) * 6 + distance(nest, point) * 0.15 - tile.grass;
    if (world.simulationVersion >= 56) {
      // 元の寝床と同じ木に集中せず、今より近くなる実りを選ぶ。
      let gain = 0;
      for (const f of group.foodMemory) {
        const steps = distance(point, f);
        gain += Math.max(0, distanceToHome(world, f) - steps) * f.fruit / (1 + steps);
      }
      if (!gain) continue;
      score -= gain;
    }
    choices.push({ x, y, score });
  }
  choices.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);
  const site = choices.find(p => findPath(world, nest, p));
  return site ? xy(site) : null;
}

function newSite(world, group, nest, members, pair) {
  const meals = world.characters.length * MEALS_PER_DAY;
  if (!group.foodMemory.length || reserve(world) < meals) return null;
  const sources = foodSources(world);
  if (sources.reduce((sum, s) => sum + s.stock, 0) < meals) return null;

  // 先約や収穫済みの実を当てにせず、見ていない実りを探しに行かない。
  const key = p => tileIndex(world, p.x, p.y);
  const stock = new Map(sources.map(s => [key(s.point), s.stock]));
  const food = group.foodMemory.map(p => ({
    ...xy(p), fruit: Math.min(Math.floor(p.fruit), stock.get(key(p)) ?? 0),
  })).filter(p => p.fruit);
  const needed = pair.length * MEALS_PER_DAY;
  const staying = (members.length - pair.length) * MEALS_PER_DAY;
  if (food.reduce((sum, p) => sum + p.fruit, 0) < needed) return null;
  const homes = competingHomes(world);
  const gainAt = foragingGain(homes, food);

  // 二人の一日分を賄える候補のうち、踏み荒らされず乾いた草地で、縁が広い場所を選ぶ。
  // 同点なら地図の上から、同じ行では左から。場所を決めるための抽選はしない。
  let best = null, highest = 0;
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const tile = tileAt(world, x, y);
    if (tile.grass < 0.15 || tile.wear > 0.45) continue;
    const point = { x, y };
    const gain = gainAt(point);
    if (gain < needed || !available(world, point)) continue;
    const edge = neighbors(world, x, y).length;
    const score = gain * edge * (1 + tile.grass) * (1 - tile.wear) * (1 - surfaceWater(tile));
    if (score <= highest) continue;
    // 新居も同じ木へ通う。独立後の取り分で元の家も食べていけるか確かめる。
    const projected = [...homes, point];
    if (nearbyStock(world, nest, sources, projected) < staying
      || nearbyStock(world, point, sources, projected) < needed || !findPath(world, nest, point)) continue;
    best = point;
    highest = score;
  }
  return best;
}

// 独立心の順で組を調べ、両家のうち次の子育ての機会が短い方をできるだけ長くする。
function splitPair(world, adults, members) {
  let best = null, longest = 0;
  for (const [i, a] of adults.entries()) {
    for (const b of adults.slice(i + 1)) {
      const staying = members.filter(m => m !== a && m !== b);
      if (world.simulationVersion >= 61 && !staying.some(m => stageOf(m) === 'adult')) continue;
      const overlap = Math.min(breedingWindow(world, [a, b]), breedingWindow(world, staying));
      if (overlap > longest) {
        best = [a, b];
        longest = overlap;
      }
    }
  }
  return best;
}

function planSplit(world, group, members, nest) {
  const local = world.simulationVersion >= 56;
  if (nest.leaves < LEAF_BUNDLE * 2 || nest.twigs < LEAF_BUNDLE * 2
    || (local ? floorWater(world, nest) : nest.dampExposure) >= 0.55
    || world.weather === 'rain' || !daylight(world)
    || members.some(a => a.character.intent === 'relocate' || a.social.task?.kind === 'pack')) return;
  const adults = members.filter(a => stageOf(a) === 'adult' && a.health >= 60)
    .sort((a, b) => b.traits.independence - a.traits.independence || a.id - b.id);
  if (adults.length < 2) return;
  const pair = local ? splitPair(world, adults, members) : adults.slice(0, 2);
  if (!pair) return;
  const site = world.simulationVersion >= 61 ? newSite(world, group, nest, members, pair) : legacySite(world, group, nest);
  if (!site) return;
  const builders = pair.map(a => a.id);
  group.split = { ...site, started: world.tick, builders, leaf: null, twig: null };
  recordEvent(world, 'nest-site', builders.map(actorName).join('と') + 'が、新しい寝床の場所を見つけた。', site);
}

// 先に現地と経路を確かめ、実際に元の寝床へ着いてから一束を持ち出す。
export function beginSplitWork(world, start) {
  const site = world.group?.split;
  if (!site) return false;
  const { actor, character: c, nest } = world;
  const kind = MATERIALS[site.builders.indexOf(actor.id)];
  if (!kind || !available(world, site) || c.hunger > 40 || c.energy < 45) return false;
  if (site[kind]) return start(world, 'explore', site);
  if (distance(c, nest)) return start(world, 'explore', nest);
  if (nest[kind === 'leaf' ? 'leaves' : 'twigs'] < LEAF_BUNDLE || !start(world, 'build', site)) return false;
  removeNestMaterial(nest, kind, LEAF_BUNDLE);
  updateNestComfort(world);
  c.materialKind = c.carrying = kind;
  c.carryingFrom = xy(nest);
  c.carriedTraits = materialProfile(nest);
  return true;
}

export function deliverSplitMaterial(world) {
  const site = world.group?.split;
  const c = world.character;
  if (!site || distance(c, site) || !available(world, site) || !c.carrying || site[c.carrying]
    || c.carrying !== MATERIALS[site.builders.indexOf(world.actor.id)]) return false;
  site[c.carrying] = materialProfile({ materialTraits: c.carriedTraits });
  c.carrying = c.carryingFrom = c.carriedTraits = c.materialKind = null;
  return true;
}

function cancelSplit(world, group) {
  const site = group.split;
  if (site.leaf || site.twig) returnNestMaterials(world, {
    ...xy(site), leaves: site.leaf ? LEAF_BUNDLE : 0, twigs: site.twig ? LEAF_BUNDLE : 0,
    materialTraits: { leafWidth: site.leaf?.leafWidth, branchSpread: site.twig?.branchSpread },
  });
  group.crowdedTicks = 0;
  group.split = null;
}

function finishSplit(world, group, builders) {
  const site = group.split;
  const created = createGroup(world.population.nextGroupId++);
  const nest = { ...xy(site), id: created.nestId, leaves: LEAF_BUNDLE, twigs: LEAF_BUNDLE,
    materialTraits: { leafWidth: site.leaf.leafWidth, branchSpread: site.twig.branchSpread },
    architecture: neutralArchitecture(), furnishings: emptyFurnishings(),
    comfort: 0, repairs: 0, dampExposure: 0 };
  world.nests.push(nest);
  world.groups.push(created);
  for (const actor of builders) {
    changeHome(actor);
    actor.groupId = created.id;
  }
  updateNestComfort(actorView(world, builders[0]));
  reportFood(world, created, builders);
  group.split = null;
  group.crowdedTicks = 0;
  world.stats.nestBuilds++;
  world.progress.saveTick = world.tick;
  recordEvent(world, 'group-split', builders.map(a => actorName(a.id)).join('と') + 'が寝床を作り、独立した。',
    { ...xy(site), groupId: created.id, important: true });
}

function mergeSingle(world, group, actor) {
  const options = world.groups.filter(g => g !== group && !g.split).map(g => ({
    group: g, nest: world.nests.find(n => n.id === g.nestId),
    count: world.characters.filter(a => a.groupId === g.id).length,
  })).filter(item => item.count > 0 && item.count < (world.simulationVersion >= 56
    ? neighbors(world, item.nest.x, item.nest.y).length : LEGACY_CROWDED_SIZE - 1));
  options.sort((a, b) => distance(actor.character, a.nest) - distance(actor.character, b.nest) || a.group.id - b.group.id);
  const to = options.find(item => findPath(world, actor.character, item.nest));
  if (!to) return false;
  joinGroup(world, actor, to.group, to.nest);
  return true;
}

function joinGroup(world, actor, group, nest) {
  changeHome(actor);
  actor.groupId = group.id;
  recordEvent(world, 'group-merge', actorName(actor.id) + 'が仲間の群れに加わった。',
    { ...xy(nest), actorId: actor.id, groupId: group.id, important: true });
  if (world.simulationVersion >= 56) world.progress.saveTick = world.tick;
}

// まだ育つ子も数える。隣家の次の親が一組残るときにだけ、手の空いた成体が移る。
function welcomeNeighbor(world, group, members, nest) {
  if (!members.length || breedingWindow(world, members) >= TICKS_PER_DAY || floorWater(world, nest) >= 0.55
    || members.length >= neighbors(world, nest.x, nest.y).length || !group.foodMemory.length) return;
  const donors = world.groups.filter(other => other !== group && !other.split)
    .flatMap(other => {
      const family = world.characters.filter(a => a.groupId === other.id);
      return family.filter(a => breedingWindow(world, family.filter(b => a !== b)) >= TICKS_PER_DAY
        && breedingWindow(world, [...members, a]) >= TICKS_PER_DAY);
    })
    .filter(a => stageOf(a) === 'adult' && !a.character.carrying && !a.social.task
      && a.health >= 60 && a.character.intent !== 'relocate')
    .sort((a, b) => distance(a.character, nest) - distance(b.character, nest)
      || b.traits.independence - a.traits.independence || a.id - b.id);
  const actor = donors.find(a => findPath(world, a.character, nest));
  if (!actor) return;
  joinGroup(world, actor, group, nest);
  members.push(actor);
}

function retireGroup(world, group, nest) {
  abandonNest(world, nest);
  world.groups.splice(world.groups.indexOf(group), 1);
  world.nests.splice(world.nests.indexOf(nest), 1);
  if (!world.nests.length) {
    // 無人の庭の地図中心。材料は全て旧居側にある。
    world.nest = { ...xy(nest), leaves: 0, twigs: 0, comfort: 0, repairs: 0, dampExposure: 0,
      architecture: neutralArchitecture(), materialTraits: materialProfile(), furnishings: emptyFurnishings() };
  }
}

// 同じtickにできた群れの再分裂を防ぐ。所属変更と空き寝床の整理は行動が全員終わった後。
export function updateGroups(world) {
  for (const group of world.groups.slice()) {
    const members = world.characters.filter(a => a.groupId === group.id);
    const nest = world.nests.find(n => n.id === group.nestId);
    if (group.split) {
      const site = group.split;
      const builders = site.builders.map(id => members.find(a => a.id === id));
      if (members.length < 4 || builders.some(a => !a || stageOf(a) !== 'adult')
        || world.tick - site.started > TICKS_PER_DAY || !available(world, site)) cancelSplit(world, group);
      else if (site.leaf && site.twig) finishSplit(world, group, builders);
      if (members.length) continue;
    }
    if (world.simulationVersion >= 56 && world.groups.length > 1 && !(world.tick % 200)) {
      welcomeNeighbor(world, group, members, nest);
    }
    if (!members.length || (members.length === 1 && world.groups.length > 1
      && !(world.tick % 200) && mergeSingle(world, group, members[0]))) {
      retireGroup(world, group, nest);
      continue;
    }
    if (world.tick % ENVIRONMENT_INTERVAL) continue;
    reportFood(world, group, members);
    const beds = neighbors(world, nest.x, nest.y).length;
    const crowded = world.simulationVersion < 56 ? members.length >= LEGACY_CROWDED_SIZE
      : members.length > beds || (world.simulationVersion >= 61 && world.groups.length === 1 && members.length === beds);
    group.crowdedTicks = crowded ? group.crowdedTicks + ENVIRONMENT_INTERVAL : 0;
    if (group.crowdedTicks >= CROWDED_TICKS && !(world.tick % 100)) planSplit(world, group, members, nest);
  }
}

export function validGroups(world) {
  const tick = v => Number.isSafeInteger(v) && v >= 0 && v <= world.tick;
  const land = p => Number.isInteger(p?.x) && Number.isInteger(p.y) && isWalkable(world, p.x, p.y);
  const unit = v => Number.isFinite(v) && v >= 0 && v <= 1;
  return world.groups.every(group => {
    if (!Number.isSafeInteger(group.crowdedTicks) || group.crowdedTicks < 0
      || (group.observedAt !== null && !tick(group.observedAt)) || !Array.isArray(group.foodMemory)
      || group.foodMemory.length > MEMORY_LIMIT || group.foodMemory.some(item => !land(item)
        || !tick(item.lastSeen) || !Number.isFinite(item.fruit) || item.fruit < 1 || item.fruit > MAX_FRUIT)
      || new Set(group.foodMemory.map(p => p.y * world.width + p.x)).size !== group.foodMemory.length) return false;
    const site = group.split;
    if (site === null) return true;
    return land(site) && tick(site.started) && world.tick - site.started <= TICKS_PER_DAY
      && Array.isArray(site.builders) && site.builders.length === 2
      && site.builders[0] !== site.builders[1] && site.builders.every(id =>
        world.characters.some(a => a.id === id && a.groupId === group.id))
      && !(site.leaf && site.twig) && MATERIALS.every(kind => site[kind] === null ||
        (unit(site[kind]?.leafWidth) && unit(site[kind]?.branchSpread)));
  });
}
