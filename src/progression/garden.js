import { dayInfo } from '../simulation/time.js';
import { tileAt } from '../simulation/spatial.js';
import { initializeSocial, validateSocial } from '../character/social.js';
import { initializeWalks } from '../character/walks.js';
import { initializePersonality, validPersonality } from '../character/personality.js';
import { initializeTreasures, validTreasures } from '../character/treasures.js';
import { completeTraits, plantingSite, registerFamily, stockWildSeed, TRAITS } from './lineage.js';
import { HERITAGE_FIELDS } from '../simulation/heritage.js';
import { validBird } from '../simulation/birds.js';
import { validOrnaments } from '../simulation/ornaments.js';
import { micro } from './economy.js';
import { offerWishes } from '../records/journal.js';
import { validQueue } from './operations.js';
import { validRule } from './automation.js';

export { previewOperation, enqueueOperation } from './operations.js';
export { POWERS } from './automation.js';
export { formatLight, grantAbsence } from './economy.js';
export { plantingSite } from './lineage.js';
export { TOOLS, propagation } from './care.js';

export function initializeOutdoors(world) {
  world.bird = null;
  world.ornaments = [];
  initializeWalks(world);
}

export function initializeLife(world) {
  initializePersonality(world);
  initializeTreasures(world);
}

export function initializeProgression(world, { migrated = false } = {}) {
  if (world.progress) return world;
  const p = world.progress = {
    balance: String(micro(20)), total: '0', today: {}, yesterday: {}, fraction: '0',
    day: dayInfo(world).day, lastAbsence: null, night: -1, fireflies: [],
    seeds: [], nextSeed: 1, families: {}, cycles: '0', wind: null,
    powers: { spread: false, resonance: false, watch: 0, inherit: false },
    successes: {}, rules: [null, null, null], slotSpent: [0, 0, 0], unlocked: {
      bloom: migrated && world.stats.flowersBloomed > 0, puddle: false, nest: false, cross: false, child: false,
    },
    firstUsed: false, firstSite: null, tutorial: 'sow', wishes: [], seasonal: [], seasonalTotal: '0',
    queue: [], nextSeq: 1, lastResult: null, saveTick: world.tick,
  };
  initializeSocial(world);
  if (world.simulationVersion >= 45) initializeOutdoors(world);
  if (world.simulationVersion >= 46) initializeLife(world);
  let nextId = 1;
  for (const entry of world.diary) entry.id = nextId++;
  world.records = { nextId, processed: nextId - 1, pending: [], memories: [], photos: [], colors: {}, visits: {} };
  const observed = new Set();
  for (const flower of world.flowers) {
    completeTraits(flower.heritage);
    const family = registerFamily(world, flower);
    if (flower.phase !== 'bloom' && flower.phase !== 'seed') continue;
    flower.bloomed = true;
    if (migrated) {
      observed.add(flower.heritage.family);
      family.blooms++;
      flower.cycleSeen = family.cycles;
      family.seen = true;
      p.unlocked.bloom = true;
      if (flower.heritage.generation > 0) p.unlocked.child = true;
    }
  }
  p.unlocked.cross = observed.size >= 2;
  for (const seed of world.flowerSeeds) if (seed.heritage) completeTraits(seed.heritage);
  for (let i = 0; i < 3; i++) stockWildSeed(world);
  p.firstSite = plantingSite(world);
  offerWishes(world);
  return world;
}

const decimal = input => typeof input === 'string' && /^(0|[1-9]\d*)$/.test(input);
const count = value => Number.isSafeInteger(value) && value >= 0;
const boolean = value => typeof value === 'boolean';
const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const parents = list => Array.isArray(list) && list.length <= 2 && list.every(count);
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const validArea = (area, point) => point(area) && decimal(area.count) && color(area.color);
const listOfText = items => Array.isArray(items) && items.every(value => typeof value === 'string');
const generation = value => count(value) || (decimal(value) && BigInt(value) > Number.MAX_SAFE_INTEGER);

function validTrait(key, value) {
  if (key === 'color') return color(value);
  if (key === 'bloomTime') return ['any', 'day', 'night'].includes(value);
  return TRAITS.includes(key) && fraction(value);
}

function validHeritage(heritage, flower) {
  const fields = flower ? TRAITS : HERITAGE_FIELDS;
  return count(heritage?.family) && heritage.family <= 0xffffffff && generation(heritage.generation)
    && fields.every(key => validTrait(key, heritage[key]));
}

function validPlants(world) {
  for (const plant of [...world.flowers, ...world.flowerSeeds, ...world.trees, ...world.seeds, ...world.bushes]) {
    if (plant.parents !== undefined && !parents(plant.parents)) return false;
    if (plant.plantedBy !== undefined && !['wild', 'player', 'pikarin'].includes(plant.plantedBy)) return false;
    for (const key of ['firstGift', 'early', 'protected', 'bloomed', 'playerCare', 'dormant']) {
      if (plant[key] !== undefined && !boolean(plant[key])) return false;
    }
    for (const key of ['color', 'bloomTime', 'retention']) {
      if (plant.heritage?.[key] !== undefined && !validTrait(key, plant.heritage[key])) return false;
    }
    if (plant.pollen !== undefined && (!count(plant.pollen?.id) || plant.pollen.id === plant.id
      || !validHeritage(plant.pollen.heritage, false))) return false;
    if (plant.wind !== undefined && ![0, 1, 2, 3].includes(plant.wind)) return false;
    if (plant.cycleSeen !== undefined && !decimal(plant.cycleSeen)) return false;
    if (plant.lightGifts !== undefined && !count(plant.lightGifts)) return false;
  }
  return true;
}

function validFamily(family, point) {
  if (!family || !decimal(family.cycles) || !count(family.blooms) || typeof family.name !== 'string'
    || !generation(family.generation) || !Array.isArray(family.history) || !listOfText(family.achievements)
    || !parents(family.parents) || (family.first !== null && !point(family.first))
    || (family.trait !== null && !validTrait(family.trait, family.fixed))) return false;
  return family.history.every(item => count(item?.tick) && count(item.flowerId) && validTrait(item.trait, item.value)
    && generation(item.generation) && parents(item.parents) && listOfText(item.achievements));
}

function validRecords(world, point) {
  const records = world.records;
  if (!count(records.nextId) || !count(records.processed) || records.processed >= records.nextId
    || !records.visits || !Object.values(records.visits).every(count)
    || !records.colors || !Object.values(records.colors).every(color)
    || !Array.isArray(records.pending) || !Array.isArray(records.photos) || !Array.isArray(records.memories)) return false;
  for (const list of [records.photos, records.memories]) {
    const ids = new Set();
    for (const entry of list) {
      if (!count(entry?.id) || entry.id >= records.nextId || ids.has(entry.id)
        || !count(entry.tick) || entry.tick > world.tick || typeof entry.text !== 'string' || typeof entry.type !== 'string'
        || (entry.parents !== undefined && !parents(entry.parents))
        || (entry.x !== undefined && !point(entry))
        || (entry.previousNest !== undefined && !point(entry.previousNest))
        || (entry.color !== undefined && !color(entry.color))
        || (entry.areas !== undefined && (!Array.isArray(entry.areas) || entry.areas.length > 24
          || !entry.areas.every(area => validArea(area, point))))) return false;
      if (list === records.photos && entry.photoId !== world.id + '-' + entry.id) return false;
      ids.add(entry.id);
    }
  }
  let previous = records.processed;
  for (const entry of records.pending) {
    if (!count(entry?.id) || entry.id <= previous || entry.id >= records.nextId
      || !count(entry.tick) || entry.tick > world.tick || !['bloom', 'growth', 'pollination',
        'firefly', 'meal', 'joint-repair', 'light-gift'].includes(entry.type)) return false;
    previous = entry.id;
  }
  return true;
}

export function validateProgression(world) {
  const p = world.progress, records = world.records;
  if (!p || !records || !validateSocial(world) || !validPlants(world)
    || !validBird(world, validHeritage) || !validOrnaments(world)
    || !validPersonality(world) || !validTreasures(world)) return false;
  const point = item => item && count(item.x) && count(item.y) && !!tileAt(world, item.x, item.y);
  if (![p.balance, p.total, p.cycles, p.fraction, p.seasonalTotal].every(decimal)
    || BigInt(p.fraction) >= 12000n || !count(p.day) || !count(p.saveTick)
    || !['sow', 'light', 'bloom', 'done'].includes(p.tutorial) || !boolean(p.firstUsed)
    || (p.firstSite !== null && !point(p.firstSite))) return false;
  for (const ledger of [p.today, p.yesterday]) {
    if (!ledger || Object.values(ledger).some(amount => typeof amount !== 'string' || !/^-?\d+$/.test(amount))) return false;
  }
  if (!p.unlocked || !['bloom', 'cross', 'puddle', 'nest', 'child'].every(key => boolean(p.unlocked[key]))
    || !p.powers || ![p.powers.inherit, p.powers.spread, p.powers.resonance].every(boolean)
    || !count(p.powers.watch) || p.powers.watch > 3 || !p.successes || !Object.values(p.successes).every(count)
    || !Array.isArray(p.fireflies) || p.fireflies.length > 5 || !p.fireflies.every(count)
    || new Set(p.fireflies).size !== p.fireflies.length || (p.night !== -1 && !count(p.night))
    || ![null, 0, 1, 2, 3].includes(p.wind)) return false;
  if (!Array.isArray(p.seeds) || !count(p.nextSeed) || !p.families
    || new Set(p.seeds.map(seed => seed.id)).size !== p.seeds.length
    || p.seeds.some(seed => !count(seed.id) || seed.id >= p.nextSeed || !['flower', 'tree'].includes(seed.kind)
      || ![0, 1, 2].includes(seed.species) || !validHeritage(seed.heritage, seed.kind === 'flower')
      || !parents(seed.parents))) return false;
  for (const [id, family] of Object.entries(p.families)) {
    if (!decimal(id) || !validFamily(family, point)) return false;
  }
  if (!count(p.nextSeq) || !Array.isArray(p.queue) || !Array.isArray(p.rules) || p.rules.length !== 3
    || !Array.isArray(p.seasonal) || !p.seasonal.every(item => validArea(item, point))
    || !Array.isArray(p.wishes) || p.wishes.length > 2 || p.wishes.some(wish => !point(wish)
      || !['open', 'hold', 'accept'].includes(wish.status) || typeof wish.text !== 'string'
      || !count(wish.since) || !['home', 'bloom', 'shade', 'shore', 'meal', 'pollen'].includes(wish.id))) return false;
  if (!validQueue(world) || !Array.isArray(p.slotSpent) || p.slotSpent.length !== 3 || !p.slotSpent.every(count)
    || p.rules.some((rule, slot) => rule !== null && (!validRule(world, rule) || slot >= p.powers.watch
      || rule.spent !== p.slotSpent[slot] || typeof rule.reason !== 'string'))) return false;
  return validRecords(world, point);
}
