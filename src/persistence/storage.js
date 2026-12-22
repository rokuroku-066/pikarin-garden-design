import {
  WIDTH, HEIGHT, SAVE_VERSION, supportsSimulation,
  MAX_TREES, MAX_DEADWOOD, MAX_SEEDS, MAX_DIARY, MAX_MEMORY, MAX_EXPERIENCES, MAX_FLOWERS, MAX_BUSHES, MAX_ABANDONED_NESTS, NEST_MATERIAL_CAPACITY, FLOWER_LIGHT_CAPACITY, SEASONS,
} from '../core/config.js';
import { validateProgression } from '../progression/garden.js';
import { expandWorld, previousMap } from '../simulation/expansion.js';
import { FURNISHING_CAPACITY, FURNISHING_TASKS } from '../simulation/nest-furnishing.js';
import { actorView, bindPrimary } from '../simulation/actors.js';
import { validPopulation } from '../simulation/population.js';
import { restoreAppearances } from '../simulation/appearance.js';
import { validateSocial } from '../character/social.js';
import { validPersonality } from '../character/personality.js';
import { validTreasures } from '../character/treasures.js';
import { validateCacheTask, validateEmergence } from './emergence.js';
import { validateFireflies } from './fireflies.js';
import { validateFriends } from '../simulation/friends.js';
import { validateSeasons } from '../simulation/seasons.js';
import { validateOutings } from '../simulation/outings.js';
import { validateSettlements } from '../simulation/settlements.js';
import { validGatherings } from '../simulation/gatherings.js';
import { validLivingLight } from '../simulation/living-light.js';
import { validLandscape } from '../simulation/landscape.js';
import { validCoevolution } from '../simulation/coevolution.js';
import { validInvention } from '../character/invention.js';

export const SAVE_KEY = 'pikarin-garden.v' + SAVE_VERSION + '.world';
export const BACKUP_KEY = 'pikarin-garden.v' + SAVE_VERSION + '.backup';

const ACTIONS = ['explore', 'walk', 'forage', 'carry', 'eat', 'sleep', 'sunbathe', 'shelter', 'rest'];
const INTENTS = ['explore', 'forage', 'carry', 'sleep', 'sunbathe', 'shelter'];
const GARDEN_ACTIONS = ['gather', 'build', 'inspect', 'shake'];
const GARDEN_STATS = ['flowersBloomed', 'flowersSeeded', 'materialsGathered', 'nestBuilds', 'inspections', 'shakes'];
const STAT_KEYS = [
  'steps', 'meals', 'seedsDropped', 'germinations', 'matured',
  'sleptTicks', 'sunbathedTicks', 'rainShelteredTicks', 'fruitHarvested',
];
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function requireThat(condition, field) {
  if (!condition) throw new Error(`保存データの ${field} が不正です。`);
}

function number(value, min, max, field, integer = false) {
  requireThat(Number.isFinite(value) && value >= min && value <= max
    && (!integer || Number.isSafeInteger(value)), field);
}

function integer(value, field, max = Number.MAX_SAFE_INTEGER) {
  number(value, 0, max, field, true);
}

function choice(value, values, field) {
  requireThat(values.includes(value), field);
}

function text(value, field, maximum = 500) {
  requireThat(typeof value === 'string' && value.length > 0 && value.length <= maximum, field);
}

function array(value, maximum, field) {
  requireThat(Array.isArray(value) && value.length <= maximum, field);
}

// 無指定の個体/材料は中立形を表す。記録済みの形質を読込時に再生成・補正しない。
function heritage(value, field, optional = true) {
  if (optional && value === undefined) return;
  requireThat(isRecord(value), field);
  integer(value.family, `${field}.family`, 0xffffffff);
  if (typeof value.generation === 'string') {
    requireThat(/^[1-9]\d*$/.test(value.generation)
      && BigInt(value.generation) > BigInt(Number.MAX_SAFE_INTEGER), `${field}.generation`);
  } else integer(value.generation, `${field}.generation`);
  for (const key of ['leafWidth', 'branchSpread', 'height', 'flowerCluster']) number(value[key], 0, 1, `${field}.${key}`);
}

function materialTraits(value, field, optional = true) {
  if (optional && value === undefined) return;
  requireThat(isRecord(value), field);
  for (const key of ['leafWidth', 'branchSpread']) number(value[key], 0, 1, `${field}.${key}`);
}

function nestArchitecture(value, field, optional = false) {
  if (optional && value === undefined) return;
  requireThat(isRecord(value), field);
  integer(value.generation, `${field}.generation`);
  for (const key of ['weave', 'aspect']) number(value[key], 0, 1, `${field}.${key}`);
  for (const key of ['rim', 'wet']) {
    array(value[key], 4, `${field}.${key}`);
    requireThat(value[key].length === 4, `${field}.${key}の四辺`);
    for (const amount of value[key]) number(amount, 0, 1, `${field}.${key}`);
  }
}

function nestFurnishings(nest, field, optional = false) {
  const value = nest.furnishings;
  if (optional && value === undefined) return;
  requireThat(isRecord(value), field);
  for (const [key, maximum] of Object.entries({ ...FURNISHING_CAPACITY, loft: 1, order: 1 })) {
    number(value[key], 0, maximum, `${field}.${key}`);
  }
  // 内訳は総量の一部。二重計上を拒否し、加減算の末尾丸めだけを許す。
  const roof = value.roof;
  requireThat(value.pillow + value.decor + roof <= nest.leaves + 1e-12, `${field}の葉の内訳`);
  requireThat(value.mat + value.frame <= nest.twigs + 1e-12, `${field}の枝の内訳`);
}

function treeBranches(branches, growth, field) {
  array(branches, 6, field);
  requireThat(branches.length >= 2, `${field}の主枝2節`);
  const children = [new Set(), new Set()];
  for (const [index, branch] of branches.entries()) {
    requireThat(isRecord(branch), `${field}.${index}`);
    integer(branch.direction, `${field}.${index}.direction`, 7);
    number(branch.length, 0, 1, `${field}.${index}.length`);
    if (index < 2) {
      requireThat(branch.parent === -1 && branch.direction === [4, 0][index], `${field}の主枝と順序`);
      requireThat(branch.length === growth, `${field}の主枝と成長量`);
    } else {
      // 親は先頭の主枝だけ。先行参照に限定し、循環・深さ3以上を作らない。
      integer(branch.parent, `${field}.${index}.parent`, 1);
      requireThat(branches[branch.parent].length === 1, `${field}の分枝前の主枝伸長`);
      const siblings = children[branch.parent];
      requireThat(siblings.size < 2 && !siblings.has(branch.direction), `${field}の子枝数と方向の重複`);
      siblings.add(branch.direction);
    }
  }
}

// JSON化で消える値や循環を先に拒否し、保存成功後の状態欠損を防ぐ。
function inspectJson(value, seen, depth) {
  requireThat(depth <= 24, '構造の大きさ');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number') {
    requireThat(Number.isFinite(value), '数値');
    return;
  }
  requireThat(typeof value === 'object' && !seen.has(value), 'JSON構造');
  requireThat(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype, 'JSON構造');
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      requireThat(Object.hasOwn(value, i), '配列の欠損');
      inspectJson(value[i], seen, depth + 1);
    }
  } else {
    for (const child of Object.values(value)) inspectJson(child, seen, depth + 1);
  }
  seen.delete(value);
}

export function validateWorld(world) {
  try {
    requireThat(isRecord(world), '世界');
    requireThat(!['root', 'actor', 'group'].some(key => Object.hasOwn(world, key)), '一時的な個体ビュー');
    requireThat(world.version === SAVE_VERSION, '保存形式の版（対応外）');
    requireThat(supportsSimulation(world.simulationVersion), 'シミュレーションの版（対応外）');
    inspectJson(world, new Set(), 0);
    text(world.id, '世界ID', 256);
    const { width, height } = world;
    requireThat((width === WIDTH && height === HEIGHT)
      || (world.simulationVersion < 64 && previousMap(world)), '地図サイズ');
    integer(world.tick, 'tick');
    integer(world.rngState, '乱数状態', 0xffffffff);
    integer(world.nextTreeId, '次の木ID');
    requireThat(isRecord(world.config), '初期設定');
    text(world.config.seed, 'シード', 128);
    choice(world.config.terrain, ['meadow', 'grove', 'waterside'], '初期地形');
    choice(world.config.climate, ['mild', 'dry', 'wet'], '初期気候');
    choice(world.config.richness, ['sparse', 'balanced', 'lush'], '豊かさ');
    choice(world.config.personality, ['curious', 'balanced', 'cautious'], '性格');
    choice(world.config.speed, [0.5, 1, 2], '速度');
    choice(world.config.season, SEASONS, '開始季節');
    choice(world.weather, ['sunny', 'cloudy', 'rain'], '天候');

    array(world.tiles, width * height, '地形');
    requireThat(world.tiles.length === width * height, '地形セル数');
    for (const tile of world.tiles) {
      requireThat(isRecord(tile), '地形セル');
      choice(tile.terrain, ['land', 'water'], '地形の種類');
      for (const key of ['grass', 'moisture', 'fertility', 'wear', 'shade']) {
        number(tile[key], 0, 1, `地形.${key}`);
      }
      for (const key of ['puddle', 'footprints', 'litter', 'twigs']) number(tile[key], 0, 1, `地形.${key}`);
      requireThat(tile.litter === 0, '廃止した地上葉の在庫');
      materialTraits(tile.materialTraits, '地形の材料形質');
      integer(tile.visits, '通行回数');
      requireThat(typeof tile.shore === 'boolean', '岸辺');
    }
    const point = (value, field) => {
      requireThat(isRecord(value), field);
      integer(value.x, `${field}.x`, width - 1);
      integer(value.y, `${field}.y`, height - 1);
      requireThat(world.tiles[value.y * width + value.x].terrain === 'land', `${field}の陸地`);
    };

    array(world.trees, MAX_TREES, '木');
    const ids = new Set();
    const positions = new Set();
    for (const tree of world.trees) {
      point(tree, '木の位置');
      integer(tree.id, '木ID');
      requireThat(tree.id < world.nextTreeId && !ids.has(tree.id), '木IDの一意性');
      ids.add(tree.id);
      const position = tree.y * width + tree.x;
      requireThat(!positions.has(position), '木の重複位置');
      positions.add(position);
      number(tree.growth, 0, 1, '木の成長');
      number(tree.fruit, 0, 4, '実の量');
      integer(tree.shape, '木の形', 0xffffffff);
      number(tree.vitality, 0, 1, '木の健全さ');
      number(tree.exhaustion, 0, 1, '木の累積消耗');
      treeBranches(tree.branches, tree.growth, '木の枝');
      heritage(tree.heritage, '木の継承形質');
    }
    array(world.deadwood, MAX_DEADWOOD, '倒木');
    for (const wood of world.deadwood) {
      point(wood, '倒木の位置');
      integer(wood.id, '倒木の元木ID');
      requireThat(wood.id < world.nextTreeId && !ids.has(wood.id), '生木と倒木IDの一意性');
      ids.add(wood.id);
      integer(wood.shape, '倒木の形', 0xffffffff);
      for (const key of ['growth', 'remaining']) {
        number(wood[key], 0, 1, `倒木.${key}`);
        requireThat(wood[key] > 0, `倒木.${key}の正の量`);
      }
      treeBranches(wood.branches, wood.growth, '倒木の枝');
      heritage(wood.heritage, '倒木の継承形質');
      // 同じ根元で後代の木が育ち、さらに枯れる場合もある。位置は重複してよい。
    }
    array(world.seeds, MAX_SEEDS, '種');
    for (const seed of world.seeds) {
      point(seed, '種の位置');
      integer(seed.age, '種の経過時間');
      heritage(seed.heritage, '種の継承形質');
    }
    integer(world.nextFlowerId, '次の花ID');
    array(world.flowers, MAX_FLOWERS, '花');
    const flowerIds = new Set(), flowerPositions = new Set();
    for (const flower of world.flowers) {
      point(flower, '花の位置');
      integer(flower.id, '花ID');
      requireThat(flower.id < world.nextFlowerId && !flowerIds.has(flower.id), '花IDの一意性');
      flowerIds.add(flower.id);
      const position = flower.y * width + flower.x;
      requireThat(!flowerPositions.has(position), '花の重複位置');
      flowerPositions.add(position);
      choice(flower.kind, [0, 1, 2], '花の種類');
      choice(flower.phase, ['sprout', 'bud', 'bloom', 'seed', 'dormant'], '花の段階');
      for (const key of ['progress', 'vitality']) number(flower[key], 0, 1, `花.${key}`);
      number(flower.reserve, 0, 1, '花.reserve');
      number(flower.lightReserve, 0, FLOWER_LIGHT_CAPACITY, '花.lightReserve');
      heritage(flower.heritage, '花の継承形質');
    }
    array(world.bushes, MAX_BUSHES, '花の茂み');
    integer(world.nextBushId, '次の茂みID');
    const bushIds = new Set(), bushPositions = new Set();
    for (const bush of world.bushes) {
      point(bush, '茂みの位置');
      integer(bush.id, '茂みID');
      requireThat(bush.id < world.nextBushId && !bushIds.has(bush.id), '茂みIDの一意性');
      bushIds.add(bush.id);
      const position = bush.y * width + bush.x;
      requireThat(!bushPositions.has(position), '茂みの重複位置');
      bushPositions.add(position);
      integer(bush.shape, '茂みの形', 0xffffffff);
      choice(bush.kind, [0, 1, 2], '茂みの種類');
      choice(bush.phase, ['sprout', 'bud', 'bloom', 'seed', 'dormant'], '茂みの段階');
      for (const key of ['growth', 'vitality', 'reserve', 'progress']) number(bush[key], 0, 1, `茂み.${key}`);
      heritage(bush.heritage, '茂みの継承形質');
    }
    requireThat(validPopulation(world), '群れ・個体・家系');
    inspectNests(world, point);
    inspectPrimary(world);
    const checks = { requireThat, number, integer, array, point, heritage, isRecord };
    validateEmergence(world, checks);
    validateFireflies(world, checks);
    for (const actor of world.characters) inspectCharacter(actorView(world, actor), checks);
    if (world.simulationVersion >= 57) {
      requireThat(validateOutings(world), '外出と来訪者');
      requireThat(validateFriends(world), '仲良しと遊び');
      requireThat(validateSeasons(world), '季節と天候');
      requireThat(validateSettlements(world), '集落の建築');
    }
    if (world.simulationVersion >= 64) {
      requireThat(validGatherings(world), '待ち合わせと建物の使い道');
      requireThat(validLivingLight(world), '地面に残る光');
      requireThat(validLandscape(world), '小川と植生、リスの貯蔵');
      requireThat(validCoevolution(world), '花と生き物の関係');
      requireThat(validInvention(world), '発見と手順の伝承');
    }
    array(world.diary, MAX_DIARY, '日記');
    let previousTick = 0;
    for (const entry of world.diary) {
      requireThat(isRecord(entry), '日記の項目');
      integer(entry.tick, '日記の時刻', world.tick);
      requireThat(entry.tick >= previousTick, '日記の順序');
      previousTick = entry.tick;
      text(entry.type, '日記の種類', 80);
      text(entry.text, '日記の本文', 1000);
    }
    requireThat(isRecord(world.stats), '統計');
    for (const key of STAT_KEYS) integer(world.stats[key], `統計.${key}`);
    integer(world.stats.withered, '統計.withered');
    for (const key of GARDEN_STATS) integer(world.stats[key], `統計.${key}`);
    integer(world.stats.flowersWithered, '統計.flowersWithered');
    for (const key of ['bushesBloomed', 'bushesSeeded', 'bushesWithered']) integer(world.stats[key], `統計.${key}`);
    integer(world.stats.nestMoves, '統計.nestMoves');
    integer(world.stats.leafHeaps, '統計.leafHeaps');
    integer(world.stats.treesFelled, '統計.treesFelled');
    integer(world.stats.lightGifts, '統計.lightGifts');
    for (const key of ['nestFurnishings', 'nestTendings']) integer(world.stats[key], `統計.${key}`);
    requireThat(validateProgression(world), '交流と記録');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '保存データを検査できませんでした。' };
  }
}

// JSONでは参照の共有が失われる。再接続の前に、先頭個体と別名の内容が一致するか検査する。
function sameState(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && sameState(a[key], b[key]));
}

function inspectPrimary(world) {
  const first = world.characters[0];
  for (const key of ['character', 'social', 'personality', 'treasures']) {
    requireThat(sameState(world[key], first ? first[key] : null), '先頭個体の' + key);
  }
  if (first) {
    const group = world.groups.find(item => item.id === first.groupId);
    const nest = world.nests.find(item => item.id === group.nestId);
    requireThat(sameState(world.nest, nest), '先頭個体の寝床');
  }
}

function inspectNests(world, point) {
  const positions = new Set();
  function place(nest, field) {
    point(nest, field + 'の位置');
    const position = nest.y * world.width + nest.x;
    requireThat(!positions.has(position), '寝床の重複位置');
    positions.add(position);
    for (const key of ['leaves', 'twigs']) number(nest[key], 0, NEST_MATERIAL_CAPACITY, field + '.' + key);
  }
  if (!world.nests.length) point(world.nest, '無人の庭の基準位置');
  for (const nest of world.nests) {
    place(nest, '寝床');
    nestArchitecture(nest.architecture, '寝床の組み方');
    materialTraits(nest.materialTraits, '寝床の材料形質');
    nestFurnishings(nest, '寝床の仕立て');
    number(nest.comfort, 0, 1, '寝床.comfort');
    integer(nest.repairs, '寝床の補修回数');
    number(nest.dampExposure, 0, 1, '寝床の濡れ経験');
  }
  array(world.abandonedNests, MAX_ABANDONED_NESTS, '旧寝床');
  for (const nest of world.abandonedNests) {
    place(nest, '旧寝床');
    nestArchitecture(nest.architecture, '旧寝床の組み方', true);
    materialTraits(nest.materialTraits, '旧寝床の材料形質');
    nestFurnishings(nest, '旧寝床の仕立て', true);
  }
}

function inspectCharacter(world, checks) {
  const { width, height } = world;
  const { point } = checks;
  validateCacheTask(world, checks);
  requireThat(validateSocial(world) && validPersonality(world) && validTreasures(world), '交流・個性・宝物');
  point(world.character, 'ぴかりん');
  const character = world.character;
  point({ x: character.previousX, y: character.previousY }, 'ぴかりんの前の位置');
  choice(character.facing, ['front', 'back', 'left', 'right'], '向き');
  const additionalActions = [...GARDEN_ACTIONS, 'relocate', 'chop', 'shareLight', 'nestWork', 'stockForage', 'storeFruit', 'retrieveFruit', 'social'];
  if (world.simulationVersion >= 64) additionalActions.push('invent');
  choice(character.action, [...ACTIONS, ...additionalActions], '行動');
  choice(character.intent, [...INTENTS, ...additionalActions], '目的');
  choice(character.carrying, [null, 'fruit', 'leaf', 'twig'], '運んでいる物');
  if (character.fruitHeritage !== null) {
    heritage(character.fruitHeritage, '運ぶ実の継承形質', false);
    requireThat(character.carrying === 'fruit', '実の形質と所持品');
  }
  if (character.carriedTraits !== null) {
    materialTraits(character.carriedTraits, '運ぶ材料の形質', false);
    requireThat(['leaf', 'twig'].includes(character.carrying), '材料形質と所持品');
  }
  for (const key of ['hunger', 'energy', 'light']) number(character[key], 0, 100, key);
  integer(character.actionTicks, '行動経過');
  integer(character.moveCooldown, '移動待ち');
  integer(character.lastDecisionTick, '判断時刻', world.tick);
  choice(character.materialKind, [null, 'leaf', 'twig'], '採集する材料');
  choice(character.inspectKind, [null, 'flower', 'water', 'nest', 'bush', 'puddle'], '観察する対象');
  integer(character.lastLeisureTick, '寄り道時刻', world.tick);
  integer(character.lastBuildTick, '寝床作業時刻', world.tick);
  number(character.wetness, 0, 1, '体の濡れ');
  if (character.inspectFlowerId !== null) {
    integer(character.inspectFlowerId, '観察する花ID');
    requireThat(character.inspectFlowerId < world.nextFlowerId, '観察する花IDの範囲');
    requireThat(character.intent === 'inspect' && character.inspectKind === 'flower', '花IDと観察の目的');
    // 消失直後の保存も受け入れ、参照先の実在・段階は次の行動更新で確かめる。
  }
  if (character.target !== null) point(character.target, '目標');
  if (character.carryingFrom !== null) point(character.carryingFrom, '採集元');
  array(character.path, width * height, '経路');
  if (character.inspectKind === 'puddle') {
    requireThat(world.simulationVersion >= 60 && character.intent === 'inspect'
      && character.target && character.target.y < height - 1 && character.path.length <= 4, '水たまりの観察位置');
  }
  let previous = character;
  for (const step of character.path) {
    point(step, '経路セル');
    requireThat(Math.abs(previous.x - step.x) + Math.abs(previous.y - step.y) === 1, '経路の隣接');
    previous = step;
  }
  if (additionalActions.includes(character.intent)) {
    requireThat(character.target !== null && previous.x === character.target.x
      && previous.y === character.target.y, '追加行動の目標と経路終点');
    if (character.intent === 'gather') requireThat(character.materialKind !== null, '採集材料の種類');
    if (character.intent === 'inspect') requireThat(character.inspectKind !== null, '観察対象の種類');
  }
  choice(character.nestTask, [null, ...FURNISHING_TASKS], '寝床を整える作業');
  integer(character.lastNestWorkTick, '寝床を整えた時刻', world.tick);
  if (character.nestTask !== null) {
    requireThat(character.intent === 'nestWork', '寝床作業と目的');
    requireThat(character.action === (character.path.length ? 'walk' : 'nestWork'), '寝床作業の移動と実作業');
    requireThat(character.carrying === null && character.carryingFrom === null, '寝床作業の手ぶら状態');
    requireThat(character.materialKind === null && character.gatherSource === null && character.cutTarget === null
      && character.lightTarget === null, '寝床作業と他の材料・光作業の分離');
    requireThat(character.inspectKind === null && character.inspectFlowerId === null, '寝床作業と観察の分離');
    requireThat(character.target !== null && character.target.x === world.nest.x
      && [world.nest.y - 1, world.nest.y].includes(character.target.y), '寝床作業の北縁と中心の足場');
  }
  if (character.intent === 'nestWork' || character.action === 'nestWork') {
    requireThat(character.nestTask !== null && character.intent === 'nestWork', '寝床作業の種類と目的');
  }
  choice(character.gatherSource, [null, 'abandonedNest', 'tree', 'bush'], '材料の採取元');
  if (character.gatherSource === 'abandonedNest') {
    requireThat(character.intent === 'gather', '旧居材を採る目的');
    requireThat(character.carrying === null && character.carryingFrom === null, '旧居材を採る前の手ぶら状態');
    requireThat(character.action === (character.path.length ? 'walk' : 'gather'), '旧居材採集の移動と作業');
    // 旧居の風化・消失直後も保存できる。在庫と実在は次の行動更新で再確認する。
  }
  const plantSource = ['tree', 'bush'].includes(character.gatherSource);
  if (plantSource) {
    const plant = character.gatherTarget;
    point(plant, '葉を採る植物の位置');
    integer(plant.id, '葉を採る植物ID');
    requireThat(plant.id < (character.gatherSource === 'tree' ? world.nextTreeId : world.nextBushId), '採葉対象IDの範囲');
    requireThat(character.intent === 'gather' && character.materialKind === 'leaf', '植物から葉を採る目的');
    requireThat(character.carrying === null && character.carryingFrom === null, '採葉前の手ぶら状態');
    requireThat(character.action === (character.path.length ? 'walk' : 'gather'), '採葉の移動と作業');
    requireThat(character.target !== null && Math.abs(character.target.x - plant.x)
      + Math.abs(character.target.y - plant.y) === 1, '採葉対象と隣接する足場');
    requireThat(character.cutTarget === null && character.lightTarget === null && character.nestTask === null
      && character.inspectKind === null && character.inspectFlowerId === null, '採葉と他作業の分離');
    // 消失した直後も保存可能。対象の実在・葉量は行動更新で再確認する。
  } else requireThat(character.gatherTarget === null, '採葉以外の対象');
  if (character.intent === 'gather' && character.materialKind === 'leaf') {
    requireThat(plantSource || character.gatherSource === 'abandonedNest', '廃止した地上葉の採取');
  }
  if (character.cutTarget !== null) {
    point(character.cutTarget, '伐採する木の位置');
    integer(character.cutTarget.id, '伐採する木ID');
    requireThat(character.cutTarget.id < world.nextTreeId, '伐採する木IDの範囲');
    requireThat(character.intent === 'chop', '伐採対象と作業の目的');
    requireThat(character.materialKind === 'twig', '伐採する材料');
    requireThat(character.carrying === null && character.carryingFrom === null, '伐採前の手ぶら状態');
    requireThat(character.gatherSource === null, '伐採と旧居材の分離');
    requireThat(character.inspectKind === null && character.inspectFlowerId === null, '伐採と観察の分離');
    requireThat(character.target !== null && character.target.y === character.cutTarget.y
      && Math.abs(character.target.x - character.cutTarget.x) === 3, '伐採対象と左右の足場');
    requireThat(character.action === (character.path.length ? 'walk' : 'chop'), '伐採の移動と作業');
    // 対象が消えた直後も再開できる。実在・資源条件は次の行動更新で再確認する。
  }
  if (character.intent === 'chop' || character.action === 'chop') {
    requireThat(character.cutTarget !== null && character.intent === 'chop', '伐採の対象と目的');
  }
  if (character.lightTarget !== null) {
    point(character.lightTarget, '光を分ける花の位置');
    integer(character.lightTarget.id, '光を分ける花ID');
    requireThat(character.lightTarget.id < world.nextFlowerId, '光を分ける花IDの範囲');
    requireThat(character.intent === 'shareLight', '光を分ける対象と目的');
    requireThat(character.carrying === null && character.carryingFrom === null, '光を分ける手ぶら状態');
    requireThat(character.materialKind === null && character.gatherSource === null && character.cutTarget === null,
      '光を分ける行動と材料作業の分離');
    requireThat(character.inspectKind === null && character.inspectFlowerId === null, '光を分ける行動と観察の分離');
    requireThat(character.target !== null && character.target.y === character.lightTarget.y
      && Math.abs(character.target.x - character.lightTarget.x) === 3, '光を分ける対象と左右3セルの足場');
    requireThat(character.action === (character.path.length ? 'walk' : 'shareLight'), '光を分ける移動と作業');
    // 消失・移動・段階変化の直後も保持する。実在と継続条件は次の行動更新で確認する。
  }
  if (character.intent === 'shareLight' || character.action === 'shareLight') {
    requireThat(character.lightTarget !== null && character.intent === 'shareLight', '光を分ける対象と作業');
  }
  if ((character.intent === 'relocate' || character.action === 'relocate')) {
    requireThat(character.intent === 'relocate', '移転の目的');
    requireThat(character.carrying === null, '移転中の持ち物');
    requireThat(character.action === (character.path.length ? 'walk' : 'relocate'), '移転の移動と定着');
  }
  array(character.memory, MAX_MEMORY, '記憶');
  for (const memory of character.memory) {
    point(memory, '記憶の位置');
    integer(memory.lastSeen, '記憶の時刻', world.tick);
    number(memory.fruit, 0, 4, '記憶の実');
  }
  array(character.experiences, MAX_EXPERIENCES, '経験');
  const experiencePositions = new Set();
  const counts = { forage: 0, sunbathe: 0 };
  for (const experience of character.experiences) {
    point(experience, '経験の位置');
    choice(experience.kind, ['forage', 'sunbathe'], '経験の種類');
    counts[experience.kind] += 1;
    requireThat(counts[experience.kind] <= 6, '種類ごとの経験数');
    const key = `${experience.kind}:${experience.x}:${experience.y}`;
    requireThat(!experiencePositions.has(key), '経験の位置の一意性');
    experiencePositions.add(key);
    number(experience.strength, 0, 1, '経験の強さ');
    number(experience.successes, 1, Number.MAX_SAFE_INTEGER, '経験の成功回数', true);
    integer(experience.lastUsed, '経験の最終利用時刻', world.tick);
    requireThat(typeof experience.announced === 'boolean', '経験の日記記録状態');
  }
  number(character.sunbathGain, 0, 100, '日光浴中の光回復量');
  requireThat(typeof character.sunbathRecorded === 'boolean', '日光浴中の経験記録状態');
}

export function unsupportedVersion(saved) {
  return isRecord(saved)
    && ((Number.isInteger(saved.version) && saved.version !== SAVE_VERSION)
      || (Number.isInteger(saved.simulationVersion) && !supportsSimulation(saved.simulationVersion)));
}

export function restoreWorld(world) {
  const result = validateWorld(world);
  if (!result.ok) return { world: null, error: result.error };
  if (previousMap(world)) {
    // 元の寸法で検証した保存を予備に残せるよう、拡張した地図だけを再開に使う。
    try {
      world = expandWorld({ ...world });
    } catch (error) {
      return { world: null, error: error.message };
    }
    const expanded = validateWorld(world);
    if (!expanded.ok) return { world: null, error: expanded.error };
  }
  restoreAppearances(world);
  return { world: bindPrimary(world), error: null };
}

function decode(raw) {
  let world;
  try {
    world = JSON.parse(raw);
  } catch {
    return { world: null, error: '保存データのJSONが破損しています。' };
  }
  return { ...restoreWorld(world), unsupported: unsupportedVersion(world) };
}

/** 前回の正常保存だけを予備へ退避する。書き込み失敗時に成功を返さない。 */
export function saveWorld(world, storage) {
  const validation = validateWorld(world);
  if (!validation.ok) return validation;
  try {
    const previous = storage.getItem(SAVE_KEY);
    const decoded = previous === null ? null : decode(previous);
    if (decoded?.unsupported) {
      return { ok: false, error: '対応していない版の保存データを保護するため、上書きしませんでした。' };
    }
    const serialized = JSON.stringify(world);
    if (decoded?.world) {
      storage.setItem(BACKUP_KEY, previous);
    }
    storage.setItem(SAVE_KEY, serialized);
    return { ok: true };
  } catch {
    return { ok: false, error: '保存できませんでした。ブラウザの保存容量や保存の許可を確認してください。' };
  }
}

/** 明示的なリセット用。無関係なキーを残し、復元元になる予備も削除する。 */
export function resetWorld(storage) {
  try {
    storage.removeItem(BACKUP_KEY);
    storage.removeItem(SAVE_KEY);
    if (storage.getItem(SAVE_KEY) !== null || storage.getItem(BACKUP_KEY) !== null) {
      throw new Error('保存データが残っています。');
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'リセットできませんでした。ブラウザの保存の許可を確認して、ページを再読み込みしてください。' };
  }
}

/** 主保存に問題があれば予備を検証する。読み込みで既存データを書き換えない。 */
export function loadWorld(storage) {
  let primary;
  let primaryError = null;
  try {
    primary = storage.getItem(SAVE_KEY);
    if (primary !== null) {
      const result = decode(primary);
      if (result.world) return { world: result.world, error: null, source: 'primary' };
      primaryError = result.error;
    }
  } catch {
    primaryError = 'ブラウザの保存データを読み込めませんでした。';
  }
  try {
    const backup = storage.getItem(BACKUP_KEY);
    if (backup !== null) {
      const result = decode(backup);
      if (result.world) return {
        world: result.world, source: 'backup',
        error: `${primaryError ?? '主保存が見つかりませんでした。'} 前回の正常な保存から再開します。`,
      };
      return { world: null, source: null, error: `${primaryError ?? ''} 予備データも読み込めませんでした。${result.error}`.trim() };
    }
  } catch {
    return { world: null, source: null, error: primaryError ?? '予備の保存データを読み込めませんでした。' };
  }
  return { world: null, source: null, error: primaryError };
}
