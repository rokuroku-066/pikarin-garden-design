import { tileAt } from '../simulation/spatial.js';
import { initializeSocial } from '../character/social.js';
import { initializeWalks } from '../character/walks.js';
import { initializePersonality } from '../character/personality.js';
import { initializeTreasures } from '../character/treasures.js';
import { completeTraits, registerFamily } from './lineage.js';
import { HERITAGE_FIELDS } from '../simulation/heritage.js';
import { validBird } from '../simulation/birds.js';
import { validQueue } from './operations.js';

export { previewOperation, enqueueOperation } from './operations.js';

export function initializeProgression(world) {
  if (world.progress) return world;
  world.progress = { families: {}, queue: [], nextSeq: 1, lastResult: null, saveTick: world.tick };
  initializeSocial(world);
  world.bird = null;
  initializeWalks(world);
  initializePersonality(world);
  initializeTreasures(world);
  let nextId = 1;
  for (const entry of world.diary) entry.id = nextId++;
  world.records = { nextId, processed: nextId - 1, pending: [], memories: [], photos: [], colors: {}, visits: {} };
  for (const flower of world.flowers) {
    completeTraits(flower.heritage);
    const family = registerFamily(world, flower);
    if (flower.phase === 'bloom' || flower.phase === 'seed') {
      flower.bloomed = true;
      family.blooms++;
    }
  }
  for (const seed of world.flowerSeeds) if (seed.heritage) completeTraits(seed.heritage);
  return world;
}

const decimal = input => typeof input === 'string' && /^(0|[1-9]\d*)$/.test(input);
const count = value => Number.isSafeInteger(value) && value >= 0;
const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const parents = list => Array.isArray(list) && list.length <= 2 && list.every(count);
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const listOfText = items => Array.isArray(items) && items.every(value => typeof value === 'string');
const generation = value => count(value) || (decimal(value) && BigInt(value) > Number.MAX_SAFE_INTEGER);

function validOptionalTraits(traits) {
  return (traits?.color === undefined || color(traits.color))
    && (traits?.bloomTime === undefined || ['any', 'day', 'night'].includes(traits.bloomTime))
    && (traits?.retention === undefined || fraction(traits.retention));
}

export function validHeritage(heritage) {
  return count(heritage?.family) && heritage.family <= 0xffffffff && generation(heritage.generation)
    && HERITAGE_FIELDS.every(key => fraction(heritage[key])) && validOptionalTraits(heritage);
}

function validPlants(world) {
  const travelling = world.characters.map(a => a.travellingSeed).filter(Boolean);
  for (const plant of [...world.flowers, ...world.flowerSeeds, ...travelling, ...world.trees, ...world.seeds, ...world.bushes]) {
    if (plant.parents !== undefined && !parents(plant.parents)) return false;
    if (plant.plantedBy !== undefined && !['wild', 'pikarin'].includes(plant.plantedBy)) return false;
    if (plant.bloomed !== undefined && typeof plant.bloomed !== 'boolean') return false;
    if (!validOptionalTraits(plant.heritage)) return false;
    if (plant.pollen !== undefined && (!count(plant.pollen?.id) || plant.pollen.id === plant.id
      || !validHeritage(plant.pollen.heritage))) return false;
    if (plant.lightGifts !== undefined && !count(plant.lightGifts)) return false;
  }
  return true;
}

function validFamily(family, point) {
  return family && count(family.blooms) && typeof family.name === 'string'
    && generation(family.generation) && listOfText(family.achievements)
    && parents(family.parents) && point(family.first);
}

function validRecords(world, point) {
  const records = world.records;
  if (!count(records.nextId) || !count(records.processed) || records.processed >= records.nextId
    || !records.visits || !Object.values(records.visits).every(count)
    || !records.colors || !Object.values(records.colors).every(color)
    || !Array.isArray(records.pending) || !Array.isArray(records.photos) || !Array.isArray(records.memories)) return false;
  // 亡くなった子も家系に残る。採番していない個体や群れの記録だけを拒否する。
  for (const list of [world.diary, records.photos, records.memories, records.pending]) {
    if (list.some(item => !item
      || (item.actorId !== undefined && (!count(item.actorId) || !item.actorId || item.actorId >= world.population.nextId))
      || (item.groupId !== undefined && (!count(item.groupId) || !item.groupId || item.groupId >= world.population.nextGroupId)))) return false;
  }
  for (const list of [records.photos, records.memories]) {
    const ids = new Set();
    for (const entry of list) {
      if (!count(entry?.id) || entry.id >= records.nextId || ids.has(entry.id)
        || !count(entry.tick) || entry.tick > world.tick || typeof entry.text !== 'string' || typeof entry.type !== 'string'
        || (entry.parents !== undefined && !parents(entry.parents))
        || (entry.x !== undefined && !point(entry))
        || (entry.previousNest !== undefined && !point(entry.previousNest))
        || (entry.color !== undefined && !color(entry.color))) return false;
      if (list === records.photos && entry.photoId !== world.id + '-' + entry.id) return false;
      ids.add(entry.id);
    }
  }
  let previous = records.processed;
  for (const entry of records.pending) {
    if (!count(entry?.id) || entry.id <= previous || entry.id >= records.nextId
      || !count(entry.tick) || entry.tick > world.tick || !['bloom', 'pollination'].includes(entry.type)
      || !count(entry.flowerId) || entry.flowerId >= world.nextFlowerId) return false;
    previous = entry.id;
  }
  return true;
}

export function validateProgression(world) {
  const p = world.progress, records = world.records;
  if (!p || !records || !validPlants(world) || !validBird(world, validHeritage)
    || !count(p.saveTick) || p.saveTick > world.tick || !validQueue(world)
    || !p.families || typeof p.families !== 'object' || Array.isArray(p.families)) return false;
  const point = item => item && count(item.x) && count(item.y) && !!tileAt(world, item.x, item.y);
  for (const [id, family] of Object.entries(p.families)) {
    if (!decimal(id) || !validFamily(family, point)) return false;
  }
  return validRecords(world, point);
}
