import { ENVIRONMENT_INTERVAL, NEST_MATERIAL_CAPACITY } from '../core/config.js';
import { recordEvent } from '../simulation/events.js';
import { isClaimed } from '../simulation/actors.js';
import { HERITAGE_FIELDS, materialProfile, mixMaterial } from '../simulation/heritage.js';
import { MAX_FLOWER_SEEDS, FLOWER_SEED_LIFETIME } from '../simulation/dispersal.js';
import { hasRelocationSpace, updateNestComfort } from '../simulation/homes.js';
import { nestRoofProtection } from '../simulation/nest-furnishing.js';
import { ornamentViewingSpots } from '../simulation/ornaments.js';
import { distance, findPath, fixtureAt, isWalkable, neighbors, ornamentAt, tileAt } from '../simulation/spatial.js';
import { dayInfo } from '../simulation/time.js';
import { LEAF_BUNDLE } from './plant-leaves.js';
import { validWalks } from './walks.js';

const PLACES = { path: '道のそば', home: '寝床の縁', shore: '水辺' };
const FIELDS = ['play', 'gift', 'care'];
export const PLAY_STEPS = 3;
export const RESPONSE_TICKS = 8;
const HOBBIES = { play: '光遊び', butterfly: '蝶を追う', firefly: '蛍を追う', stroll: '寄り道コース', ornament: '飾りを眺める' };
const CHOICES = ['tree', 'leaf', 'twig', ...Object.keys(HOBBIES)];
const TASKS = [...Object.keys(HOBBIES), 'invite', 'visit', 'pick', 'plant', 'return', 'deliver', 'report', 'pack'];
const RESPONSES = ['pet', 'call', 'play', 'gift', 'stay', 'consider', 'notice', 'sprout', 'invite', 'other-home', 'return-gift'];
const position = ({ x, y }) => ({ x, y });
const invalid = reason => ({ ok: false, reason });
const valid = { ok: true };

export function initializeSocial(world) {
  world.social = {
    history: Object.fromEntries(FIELDS.map(key => [key, { days: 0, lastDay: 0, total: '0' }])),
    learned: { path: [], home: [], shore: [] }, witnessed: [], planted: [], caredFlowers: [],
    days: [], choices: [], lastChoice: null, lastVisit: null, lastInvite: 0, lastReturn: 0,
    invitationUntil: 0, response: null, task: null, seed: null, fruit: null,
    suggestion: null, rest: null, decoration: null, packed: false, supplied: false,
    report: null, discovery: null, roofMemory: null,
  };
  return world;
}

export function react(world, kind, duration = RESPONSE_TICKS) {
  world.social.response = { kind, until: world.tick + duration };
}

function experience(world, field) {
  const item = world.social.history[field], day = dayInfo(world).day;
  item.total = String(BigInt(item.total) + 1n);
  if (item.lastDay !== day) {
    item.lastDay = day;
    item.days += 1;
  }
}

export function socialAction(world, op, apply = false) {
  const s = world.social, c = world.character;
  if (['pet', 'call', 'play'].includes(op.type)) {
    if (apply) {
      react(world, op.type);
      if (op.type === 'play' && s.task?.kind !== 'play') s.invitationUntil = world.tick + 240;
    }
    return valid;
  }
  if (op.type === 'gift') {
    const flower = world.flowers.find(item => item.id === op.id);
    if (flower?.phase !== 'bloom') return invalid('咲いている花を選んでね');
    if (flower.protected) return invalid('大切にしている花です');
    if (s.packed || c.intent === 'relocate' || s.task?.kind === 'pack') return invalid('お引っ越しの後で贈ろう');
    if (!apply) return valid;
    flower.phase = 'seed';
    flower.progress = 0;
    s.decoration = { id: flower.id, family: flower.heritage?.family ?? 0,
      color: flower.heritage?.color ?? '#f5abaf', ...position(flower) };
    experience(world, 'gift');
    react(world, 'gift');
    recordEvent(world, 'gift', 'もらったお花を、寝床のそばに飾ったよ。', {
      ...position(world.nest), flowerId: flower.id, family: s.decoration.family, parents: flower.parents ?? [],
      important: true, photo: true,
    });
    return valid;
  }
  if (!Number.isInteger(op.x) || !Number.isInteger(op.y) || !isWalkable(world, op.x, op.y)) {
    return invalid('庭の中の陸地を選んでね');
  }
  const tile = tileAt(world, op.x, op.y);
  if (op.type === 'supply') {
    if (tile.twigs < LEAF_BUNDLE) return invalid('小枝が一束ぶん足りません');
    if (isClaimed(world, 'gather', op)
      || (c.intent === 'gather' && c.materialKind === 'twig' && c.target && distance(c.target, op) === 0)) {
      return invalid('ぴかりんが拾いに向かっています');
    }
    const nest = world.nest, capacity = NEST_MATERIAL_CAPACITY;
    if (nest.twigs + LEAF_BUNDLE > capacity + Number.EPSILON * capacity) return invalid('寝床の小枝はいっぱいです');
    if (!apply) return valid;
    tile.twigs -= LEAF_BUNDLE;
    mixMaterial(nest, 'twig', LEAF_BUNDLE, nest.twigs, materialProfile(tile));
    nest.twigs = Math.min(capacity, nest.twigs + LEAF_BUNDLE);
    updateNestComfort(world);
    s.supplied = true;
    recordEvent(world, 'supply', '寝床に小枝を一束届けた。', position(nest));
    return valid;
  }
  if (op.type === 'suggest') {
    if (!hasRelocationSpace(world, op) || Math.max(tile.puddle, tile.shallow ?? 0) > 0.22
      || tile.grass <= 0.15 || tile.wear >= 0.55 || tile.stone || fixtureAt(world, op)
      || [...world.flowers, ...world.trees, ...world.bushes].some(plant => distance(plant, op) === 0)) {
      return invalid('寝床から少し離れた、乾いた草地を選んでね');
    }
    if (!findPath(world, c, op)) return invalid('そこまで歩けないみたい');
    if (apply) {
      s.suggestion = position(op);
      react(world, world.nest.dampExposure < 0.55 ? 'stay' : 'consider', 16);
      recordEvent(world, 'suggest', '新しい寝床によさそうな草地を教えた。', position(op));
    }
    return valid;
  }
  if (op.type === 'rest') {
    if (!world.abandonedNests.some(nest => distance(nest, op) === 0)) return invalid('以前の寝床を選んでね');
    if (apply) {
      s.rest = position(op);
      recordEvent(world, 'rest-place', '前のおうちでひと休みできるようになった。', s.rest);
    }
    return valid;
  }
  return invalid('そのふれあいは選べません');
}

export function plantingPlace(world, point) {
  if (neighbors(world, point.x, point.y).some(p => tileAt(world, p.x, p.y).wear >= 0.25)) return 'path';
  if (tileAt(world, point.x, point.y)?.shore) return 'shore';
  if (distance(point, world.nest) <= 4) return 'home';
  return null;
}

export function witnessSowing(world, seed) {
  if (!world.social || distance(seed, world.character) > 5 || world.character.action === 'sleep') return;
  react(world, 'notice');
  const place = plantingPlace(world, seed);
  if (place && world.social.learned[place].length < 3) world.social.witnessed.push({ seedId: seed.id, place });
}

function recognizeBloom(world, flower) {
  const s = world.social;
  if (world.character.action === 'sleep' || distance(flower, world.character) > 5) return;
  const index = s.witnessed.findIndex(item => item.seedId === flower.originSeedId);
  if (index < 0) return;
  const [{ place }] = s.witnessed.splice(index, 1), seen = s.learned[place];
  if (seen.includes(flower.id) || seen.length >= 3) return;
  seen.push(flower.id);
  if (seen.length === 3) {
    react(world, 'notice');
    recordEvent(world, 'learn-sow', PLACES[place] + 'に種をまくと、お花が咲くんだね！', {
      ...position(flower), flowerId: flower.id, important: true,
    });
  }
}

export function witnessBloom(world, flower) {
  if (!world.social) return;
  if (flower.firstGift) react(world, 'notice', 16);
  const cared = world.social.caredFlowers;
  const index = cared.indexOf(flower.id);
  if (index >= 0) cared.splice(index, 1);
  if (flower.playerCare && (world.actor ? index >= 0 : flower.lightGifts > (flower.sharedGifts ?? 0))) {
    flower.sharedGifts = flower.lightGifts;
    experience(world, 'care');
    recordEvent(world, 'joint-flower', '一緒にお世話した花が咲いたよ。', {
      ...position(flower), flowerId: flower.id, important: true,
    });
  }
  recognizeBloom(world, flower);
  if (world.social.history.care.days >= 3) world.social.discovery = { ...position(flower), flowerId: flower.id };
}

export function sharedRepair(world) {
  const s = world.social;
  if (!s?.supplied) return;
  s.supplied = false;
  experience(world, 'care');
  recordEvent(world, 'joint-repair', 'ふたりで寝床を直したよ。', { ...position(world.nest), important: true });
}

function today(world) {
  const days = world.social.days;
  const day = dayInfo(world).day;
  if (days.at(-1)?.day !== day) {
    days.push({ day, awake: 0, leisure: 0, forageSteps: 0, chases: 0 });
    if (days.length > 12) days.shift();
  }
  return days.at(-1);
}

export function rememberChoice(world, kind, point) {
  const s = world.social;
  if (!s) return;
  let item = s.choices.find(entry => entry.kind === kind && (kind !== 'tree' || entry.id === point.id));
  if (!item) {
    if (kind === 'tree') s.choices = s.choices.filter(entry => entry.kind !== 'tree'
      || world.trees.some(tree => tree.id === entry.id));
    item = { kind, count: 0, ...position(point) };
    if (kind === 'tree') item.id = point.id;
    s.choices.push(item);
  }
  item.count += 1;
  Object.assign(item, position(point));
}

export function completePlay(world, kind) {
  const s = world.social, c = world.character;
  if (kind === 'play') {
    experience(world, 'play');
    s.lastVisit = position(c);
  }
  if (kind === 'butterfly') today(world).chases += 1;
  rememberChoice(world, kind, c);
}

export function tickSocial(world) {
  const s = world.social, c = world.character;
  if (!s) return;
  const row = today(world);
  if (c.action !== 'sleep') {
    row.awake += 1;
    if (c.intent === 'inspect' || c.intent === 'shareLight' || (c.intent === 'social' && s.task?.kind !== 'pack')) {
      row.leisure += 1;
    }
    if (c.intent === 'forage' && c.path.length && c.moveCooldown === 0) row.forageSteps += 1;
  }
  if (s.response && s.response.until <= world.tick) s.response = null;
  if (world.tick % ENVIRONMENT_INTERVAL !== 0) return;
  if (s.caredFlowers.length) s.caredFlowers = s.caredFlowers.filter(id => world.flowers.some(f => f.id === id));
  if (world.weather === 'rain' && distance(c, world.nest) < 2) {
    const protection = nestRoofProtection(world);
    if (protection > (s.roofMemory?.protection ?? 0)) {
      s.roofMemory = { ...materialProfile(world.nest), protection };
    }
  }
  if (s.witnessed.length) {
    for (const flower of world.flowers) if (flower.phase === 'bloom') recognizeBloom(world, flower);
    s.witnessed = s.witnessed.filter(item => world.flowerSeeds.some(seed => seed.id === item.seedId)
      || world.flowers.some(flower => flower.originSeedId === item.seedId));
  }
  if (s.planted.length) {
    s.planted = s.planted.filter(id => {
      const flower = world.flowers.find(item => item.originSeedId === id && item.plantedBy === 'pikarin');
      if (!flower) return world.flowerSeeds.some(seed => seed.id === id);
      if (c.action === 'sleep' || distance(c, flower) > 5) return true;
      s.report = { ...position(flower), flowerId: flower.id, type: 'own-sprout' };
      react(world, 'sprout', 16);
      recordEvent(world, 'own-sprout', 'ここ、ひとつ空いてたから！　まいた種から芽が出たよ。', {
        ...s.report, parents: flower.parents ?? [], important: true, photo: true,
      });
      return false;
    });
  }
}

export function socialSummary(world) {
  const s = world.social;
  const total = rows => {
    const stats = { awake: 0, leisure: 0, forageSteps: 0, chases: 0 };
    for (const row of rows) for (const key of Object.keys(stats)) stats[key] += row[key];
    return { ...stats, percent: stats.awake ? Math.round(100 * stats.leisure / stats.awake) : 0 };
  };
  const labels = { leaf: '葉っぱ', twig: '小枝', ...HOBBIES };
  const favorites = [['tree'], ['leaf', 'twig'], Object.keys(HOBBIES)].flatMap(kinds => {
    const best = s.choices.filter(item => kinds.includes(item.kind)).sort((a, b) => b.count - a.count)[0];
    if (!best) return [];
    const { x, y, count, kind } = best;
    return [{ x, y, count, label: labels[kind] ?? '木の実（' + (x + 1) + ', ' + (y + 1) + '）' }];
  });
  return { recent: total(s.days.slice(-6)), previous: total(s.days.slice(-12, -6)), favorites };
}

const count = value => Number.isSafeInteger(value) && value >= 0;
const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const decimal = value => typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value);

function validCargo(heritage) {
  if (!heritage || !count(heritage.family) || heritage.family > 0xffffffff
    || HERITAGE_FIELDS.some(key => !fraction(heritage[key]))) return false;
  return count(heritage.generation)
    || (decimal(heritage.generation) && BigInt(heritage.generation) > Number.MAX_SAFE_INTEGER);
}

function validTask(world, point) {
  const s = world.social, c = world.character, task = s.task;
  if (task === null) return c.intent !== 'social' && c.action !== 'social' && s.seed === null && s.fruit === null;
  if (!task || !TASKS.includes(task.kind) || !point(c.target) || !point(task.target) || distance(c.target, task.target)
    || c.carrying !== null || c.carryingFrom !== null || c.intent !== 'social'
    || c.action !== (c.path.length ? 'walk' : 'social')) return false;
  if (['pick', 'plant', 'pack'].includes(task.kind) && !point(task.site)) return false;
  if (task.kind === 'ornament' && (!point(task.site) || !ornamentAt(world, task.site)
    || !ornamentViewingSpots(task.site).some(spot => !distance(spot, task.target)))) return false;
  if (task.kind === 'play' && (!point(task.previous) || !count(task.remaining)
    || task.remaining < 1 || task.remaining > PLAY_STEPS || distance(task.previous, task.target) !== 1)) return false;
  if (['butterfly', 'firefly', 'report', 'return'].includes(task.kind) && !count(task.id)) return false;
  if (task.kind === 'pick' && (!count(task.seedId) || task.seedId >= world.nextFlowerSeedId)) return false;
  if (task.kind === 'pack' && (!s.decoration || s.packed || distance(task.target, world.nest))) return false;
  if ((task.kind === 'plant') !== (s.seed !== null) || (task.kind === 'deliver') !== (s.fruit !== null)) return false;
  if (task.kind === 'plant') {
    const seed = s.seed;
    if (!point(seed) || !count(seed.id) || seed.id >= world.nextFlowerSeedId || seed.flight !== 0
      || seed.plantedBy || seed.firstGift || !count(seed.kind) || seed.kind > 2
      || !count(seed.age) || seed.age >= FLOWER_SEED_LIFETIME || distance(task.site, task.target) !== 1
      || world.flowerSeeds.length >= MAX_FLOWER_SEEDS || world.flowerSeeds.some(other => other.id === seed.id)
      || (seed.heritage !== undefined && !validCargo(seed.heritage))) return false;
  }
  if (task.kind === 'deliver' && (!point(s.fruit) || !count(s.fruit.id)
    || s.fruit.id >= world.nextTreeId || !validCargo(s.fruit.heritage) || distance(task.target, world.nest))) return false;
  return true;
}

export function validateSocial(world) {
  const s = world.social, c = world.character;
  const point = p => p && count(p.x) && count(p.y) && p.x < world.width && p.y < world.height;
  if (!s || !s.history || !s.learned || !Array.isArray(s.days) || s.days.length > 12
    || !Array.isArray(s.caredFlowers) || s.caredFlowers.some(id => !count(id) || id >= world.nextFlowerId)
    || new Set(s.caredFlowers).size !== s.caredFlowers.length
    || !Array.isArray(s.witnessed) || !Array.isArray(s.planted) || !Array.isArray(s.choices)) return false;
  if (!validWalks(world, point)) return false;
  for (const key of FIELDS) {
    const entry = s.history[key];
    if (!count(entry?.days) || !count(entry.lastDay) || !decimal(entry.total)
      || entry.days > entry.lastDay || entry.days > BigInt(entry.total)) return false;
  }
  for (const key of Object.keys(PLACES)) {
    const list = s.learned[key];
    if (!Array.isArray(list) || list.length > 3 || list.some(id => !count(id) || id >= world.nextFlowerId)
      || new Set(list).size !== list.length) return false;
  }
  if (s.witnessed.some(item => !count(item?.seedId) || item.seedId >= world.nextFlowerSeedId || !Object.hasOwn(PLACES, item.place))
    || s.planted.some(id => !count(id) || id >= world.nextFlowerSeedId) || new Set(s.planted).size !== s.planted.length
    || s.choices.some(item => !point(item) || !count(item.count) || !CHOICES.includes(item.kind)
      || (item.kind === 'tree' && !count(item.id)))
    || s.days.some(row => !row || ['day', 'awake', 'leisure', 'forageSteps', 'chases'].some(key => !count(row[key]))
      || row.leisure > row.awake)) return false;
  if ([s.rest, s.suggestion, s.decoration, s.discovery, s.report, s.lastVisit].some(p => p !== null && !point(p))) return false;
  if (s.rest && !world.abandonedNests.some(nest => distance(s.rest, nest) === 0)) return false;
  if (s.report && (!count(s.report.flowerId) || !['own-sprout', 'bloom'].includes(s.report.type))) return false;
  if (s.packed && (!s.decoration || c.intent !== 'relocate')) return false;
  if (s.decoration && (!count(s.decoration.id) || !count(s.decoration.family)
    || !/^#[0-9a-f]{6}$/i.test(s.decoration.color))) return false;
  if (s.lastChoice !== null && !TASKS.includes(s.lastChoice)) return false;
  if (s.response !== null && (!RESPONSES.includes(s.response?.kind) || !count(s.response.until))) return false;
  if (s.roofMemory !== null && !['leafWidth', 'branchSpread', 'protection'].every(key => fraction(s.roofMemory?.[key]))) return false;
  if (!validTask(world, point)) return false;
  return count(s.invitationUntil) && count(s.lastInvite) && count(s.lastReturn)
    && typeof s.packed === 'boolean' && typeof s.supplied === 'boolean';
}
