import { clamp, NEST_MATERIAL_CAPACITY, MAX_MEMORY, MAX_SEEDS, FOOTSTEP_WEAR, FOOTSTEP_GRASS_LOSS,
  LOOK_AROUND_TICKS } from '../core/config.js';
import { nextRandom, randomInt } from '../core/random.js';
import { crowdAt, nearbyBuilding, rainRefuge, visitGathering } from '../simulation/gatherings.js';
import { recordEventAt } from '../simulation/events.js';
import { isClaimed, stageOf } from '../simulation/actors.js';
import { beginSplitWork, deliverSplitMaterial, sharedFood } from '../simulation/groups.js';
import { MEALS_PER_DAY, reserve } from '../simulation/habitat.js';
import { daylight, dayInfo } from '../simulation/time.js';
import { isSnowing } from '../simulation/seasons.js';
import { distance, findPath, isWalkable, neighbors, tileAt } from '../simulation/spatial.js';
import { fadeExperiences, familiarity, rememberSuccess, rememberFailure } from './experience.js';
import { updateNestComfort, updateHomeExperience, homeObservationRadius, relocationCandidates,
  canRelocateTo, completeRelocation, recordNestRepair } from '../simulation/homes.js';
import { inheritHeritage, materialProfile, mixMaterial } from '../simulation/heritage.js';
import { bushCrowdsPoint } from '../simulation/bushes.js';
import { LEAF_BUNDLE as MATERIAL_BUNDLE, plantLeafCandidates, canGatherPlantLeaves, harvestPlantLeaves, faceGatherTarget } from './plant-leaves.js';
import { nestViewingPoints, isNestViewingPoint } from './nest-view.js';
import { nestBuildingPlan, isNestBuildingPoint } from './nest-work.js';
import { nestCarePlan, canContinueNestCare } from './nest-care.js';
import { NEST_WORK_TICKS, completeNestTask, removeNestMaterial, flattenNest, nestRoofProtection } from '../simulation/nest-furnishing.js';
import { SUNBATH_EXPERIENCE_GAIN, sunbathGain } from './sunlight.js';
import { isBedtime, readyToWake } from './sleep.js';
import { birthAction, sleepOrBirth } from './birth.js';
import { CUT_TICKS, woodcuttingPlan, cuttingAvailable, completeWoodcutting } from './woodcutting.js';
import { SHARE_LIGHT_TICKS, lightSharingPlans, canContinueLightSharing,
  completeLightSharing } from './flower-light.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { watchBird } from '../simulation/birds.js';
import { flowerViewingPoints } from './flower-memory.js';
import { flowerPreference } from '../simulation/coevolution.js';
import { CACHE_WORK_TICKS, foodStockPlan, foodRetrievalPlan,
  canStoreFruitAt, foodCacheAt, storeCarriedFruit, retrieveCachedFruit } from './food-cache.js';
import { rememberChoice, tickSocial } from './social.js';
import { socialCandidates, startMove, startSocial, stepSocialTask } from './social-plans.js';
import { rememberLeisure, repetitionCost, stepFriend } from '../simulation/friends.js';
import { tryOuting } from './outings.js';
import { deliverConstruction } from '../simulation/settlements.js';
import { inventionPlaceScore, stepInvention, tryInvention } from './invention.js';
import { isWarming } from '../simulation/campfire.js';
import { carryFirewood, preparingFire, stepFire, tryGatherFirewood, tryJoinFire } from './campfire.js';

const LEISURE_INTERVAL = 120;
const BUILD_INTERVAL = 120;
const SLEEP_HUNGER_LIMIT = 88;
const nestField = kind => kind === 'leaf' ? 'leaves' : 'twigs';
const isMaterial = kind => kind === 'leaf' || kind === 'twig';

export function observe(world) {
  const character = world.character;
  const radius = world.config.personality === 'curious' ? 7 : 6;
  const treePositions = new Set(world.trees.map(tree => tree.y * world.width + tree.x));
  // 枯れた採集先も、近くを実際に観測してから記憶を更新する。
  for (const memory of character.memory) {
    if (distance(character, memory) <= radius
      && !treePositions.has(memory.y * world.width + memory.x)) {
      memory.fruit = 0;
      memory.lastSeen = world.tick;
    }
  }
  for (const tree of world.trees) {
    if (distance(character, tree) > radius) continue;
    let memory = character.memory.find(item => item.x === tree.x && item.y === tree.y);
    if (!memory) {
      memory = { x: tree.x, y: tree.y, lastSeen: world.tick, fruit: tree.fruit };
      character.memory.push(memory);
    }
    memory.lastSeen = world.tick;
    memory.fruit = tree.fruit;
  }
  if (character.memory.length > MAX_MEMORY) {
    character.memory.sort((a, b) => b.lastSeen - a.lastSeen);
    character.memory.length = MAX_MEMORY;
  }
}

function clearTargets(character) {
  character.fireTarget = null;
  character.gatherSource = null;
  character.gatherTarget = null;
  character.cutTarget = null;
  character.lightTarget = null;
  character.nestTask = null;
  character.cacheTarget = null;
  character.inspectFlowerId = null;
}

function finish(character) {
  // 新しい在庫工程は完了/中断の同tickで無効な対象参照を残さない。
  if (['stockForage', 'storeFruit', 'retrieveFruit', 'social', 'lightFire', 'warmByFire'].includes(character.intent)) {
    character.intent = 'explore';
    character.action = 'rest';
  }
  character.target = null;
  character.path = [];
  character.actionTicks = 0;
  clearTargets(character);
  character.inspectKind = null;
  if (!isMaterial(character.carrying)) character.materialKind = null;
}

function start(world, intent, target, plannedPath) {
  const character = world.character;
  const path = plannedPath ?? findPath(world, character, target);
  if (path === null || (world.campfire && path.some(p => !distance(p, world.campfire)))) return false;
  character.intent = intent;
  character.target = { x: target.x, y: target.y };
  character.path = path;
  character.actionTicks = 0;
  character.lastDecisionTick = world.tick;
  character.sunbathGain = 0;
  character.sunbathRecorded = false;
  clearTargets(character);
  if (intent !== 'inspect') character.inspectKind = null;
  character.action = path.length ? (intent === 'carry' ? 'carry' : 'walk')
    : intent === 'carry' ? 'eat' : intent;
  if ((intent === 'build' || intent === 'nestWork') && !path.length) faceNestTarget(world);
  return true;
}

export function recordWake(world) {
  recordEventAt(world, 'wake', '眠りから目を覚ました。', world.character);
}

// 夜明けの短い親子の行動はその場で行い、進行は両親の更新後に一度だけ判定する。
export function beginBirthAction(world, action) {
  const { character: c, personality, social, treasures } = world;
  if (social.task?.kind === 'stroll') social.task = null;
  if (personality.dream) delete personality.flowerDreamColor;
  personality.dream = personality.gesture = treasures.viewing = null;
  c.materialKind = null;
  start(world, action, c, []);
}

export function endBirthAction(world, sleepTicks) {
  const c = world.character;
  if (!birthAction(c.action)) return;
  if (sleepTicks !== null) {
    start(world, 'sleep', c, []);
    c.actionTicks = sleepTicks + world.tick - world.population.birth.started;
  } else {
    finish(c);
    c.intent = 'explore';
    c.action = 'rest';
  }
}

// 材料の採取は一度だけ。中断時は地面へ戻し、空腹のまま運び続けない。
export function returnMaterial(world) {
  const character = world.character;
  if (!isMaterial(character.carrying)) return;
  const destination = tileAt(world, character.x, character.y);
  let surplus = MATERIAL_BUNDLE;
  if (character.carrying === 'twig') {
    const total = destination.twigs + MATERIAL_BUNDLE;
    surplus = Math.max(0, total - 1);
    mixMaterial(destination, 'twig', Math.min(MATERIAL_BUNDLE, 1 - destination.twigs),
      destination.twigs, character.carriedTraits);
    destination.twigs = clamp(total);
  }
  // 足元が満杯でも生活を優先する。置けない分は同じ場所の土へ還元し、遠くへ移さない。
  destination.fertility = clamp(destination.fertility + surplus * 0.06);
  character.carrying = null;
  character.carryingFrom = null;
  character.materialKind = null;
  character.carriedTraits = null;
}

function needsCare(world, includeRain = true) {
  const c = world.character;
  return c.hunger >= 48 || c.energy < 25 || (c.light < 48 && daylight(world) > 0)
    || dayInfo(world).phase === '夜' || (includeRain && world.weather === 'rain');
}

function shelteredRoute(world, path) {
  return [world.character, ...path].every(point => tileAt(world, point.x, point.y)?.shade >= 0.2);
}

function rainInspectionReady(world) {
  const c = world.character;
  return dayInfo(world).phase !== '夜' && daylight(world) > 0
    && c.hunger < 40 && c.energy >= 75 && c.light >= 50 && c.wetness <= 0.65;
}

// 子が育つまでの2日分を見込めないときは、通常の空腹対策と休養を優先する。
function foodForExtraActivity(world) {
  return reserve(world) >= (world.characters.length + 1) * 2 * MEALS_PER_DAY;
}

// 休みを切り上げるためだけに実を探し回らない。近くに実物と短い経路があるときだけ出発する。
function nearbyMeal(world) {
  const c = world.character;
  if (c.hunger < 40 || c.carrying || !foodForExtraActivity(world)) return false;
  const cache = foodRetrievalPlan(world);
  if (cache && cache.path.length <= 8) return start(world, 'retrieveFruit', cache.target, cache.path);
  const trees = world.trees.filter(t => t.fruit >= 1 && distance(c, t) <= 6
    && !isClaimed(world, 'forage', t) && !isClaimed(world, 'stockForage', t));
  for (const tree of trees.sort((a, b) => distance(c, a) - distance(c, b))) {
    const path = findPath(world, c, tree);
    if (path && path.length <= 8) return start(world, 'forage', tree, path);
  }
  return false;
}

function leaveShelter(world) {
  const c = world.character;
  if (dayInfo(world).phase !== '夜' && c.energy >= 75) {
    if (c.light >= 28 && nearbyMeal(world)) return true;
    if (c.light < 48 && daylight(world) > 0 && findSun(world, true)) return true;
  }
  return rainInspectionReady(world) && leisure(world, true);
}

function canContinueRainInspection(world) {
  const c = world.character;
  return world.weather === 'rain' && c.intent === 'inspect' && c.inspectKind !== 'nest'
    && !needsCare(world, false) && dayInfo(world).phase !== '夜' && c.wetness <= 0.85
    && (c.inspectKind !== 'puddle' || safePuddlePath(world, c.path))
    && c.path.length <= 4 && shelteredRoute(world, c.path);
}

function safePuddlePath(world, path) {
  return path.every(({ x, y }) => {
    const tile = tileAt(world, x, y);
    return tile?.terrain === 'land' && tile.puddle <= 0.35;
  });
}

function rainInspectionPaths(world) {
  const c = world.character, paths = new Map();
  if (!shelteredRoute(world, [])) return paths;
  const current = tileAt(world, c.x, c.y);
  const maximumPuddle = Math.max(0.35, current.puddle + 0.1);
  const key = point => point.y * world.width + point.x;
  const queue = [{ x: c.x, y: c.y }];
  paths.set(key(c), []);
  for (let i = 0; i < queue.length; i++) {
    const point = queue[i], path = paths.get(key(point));
    if (path.length >= 4) continue;
    for (const next of neighbors(world, point.x, point.y)) {
      const tile = tileAt(world, next.x, next.y);
      if (paths.has(key(next)) || tile.shade < 0.2 || tile.puddle > maximumPuddle) continue;
      paths.set(key(next), [...path, next]);
      queue.push(next);
    }
  }
  return paths;
}

function nestHasRoom(world, kind) {
  const capacity = NEST_MATERIAL_CAPACITY;
  // 2.4−0.16で2.24が落ちないよう、機械精度分だけ丸めを吸収する。
  const rounding = Number.EPSILON * capacity;
  return world.nest[nestField(kind)] <= capacity - MATERIAL_BUNDLE + rounding;
}

function repairHome(world) {
  const { character } = world;
  if (!isMaterial(character.carrying) || !isNestBuildingPoint(world, character)) return false;
  const kind = character.carrying, field = nestField(kind);
  if (!nestHasRoom(world, kind)) {
    returnMaterial(world);
    return false;
  }
  const accepted = Math.min(MATERIAL_BUNDLE, NEST_MATERIAL_CAPACITY - world.nest[field]);
  mixMaterial(world.nest, kind, accepted, world.nest[field], character.carriedTraits);
  recordNestRepair(world, kind, character.carriedTraits, accepted);
  world.nest[field] = clamp(world.nest[field] + MATERIAL_BUNDLE, 0, NEST_MATERIAL_CAPACITY);
  world.nest.repairs += 1;
  world.stats.nestBuilds += 1;
  rememberChoice(world, kind, character.carryingFrom ?? character);
  character.lastBuildTick = world.tick;
  updateNestComfort(world);
  recordEventAt(world, 'nest-build', `${kind === 'leaf' ? '葉' : '小枝'}を運び、寝床を整えた。`, world.nest);
  character.carrying = null;
  character.carryingFrom = null;
  character.carriedTraits = null;
  character.materialKind = null;
  return true;
}

function materialStock(world, point, kind, source = null) {
  if (!isMaterial(kind) || !point || !isWalkable(world, point.x, point.y)) return null;
  if (source === 'abandonedNest') {
    const store = world.abandonedNests.find(nest => distance(nest, point) === 0);
    return store ? { store, field: nestField(kind) } : null;
  }
  return source === null && kind === 'twig' ? { store: tileAt(world, point.x, point.y), field: 'twigs' } : null;
}

function materialAvailable(world, point, kind, source = null, plantTarget = null) {
  if (source === 'tree' || source === 'bush') return kind === 'leaf' && nestHasRoom(world, kind)
    && canGatherPlantLeaves(world, source, plantTarget, point);
  const stock = materialStock(world, point, kind, source);
  return stock !== null && stock.store[stock.field] >= MATERIAL_BUNDLE && nestHasRoom(world, kind);
}

function gatheringAvailable(world) {
  const c = world.character, source = c.gatherSource ?? null;
  if (c.fireTarget) return preparingFire(world) && tileAt(world, c.target.x, c.target.y)?.twigs >= MATERIAL_BUNDLE;
  // 迂回で見えなくなった旧居の在庫を先読みしない。近づいてから再確認する。
  if (source === 'abandonedNest' && distance(c, c.target) > 6) return nestHasRoom(world, c.materialKind);
  return materialAvailable(world, c.target, c.materialKind, source, c.gatherTarget);
}

function gatherMaterials(world) {
  const c = world.character;
  if (world.tick - c.lastBuildTick < BUILD_INTERVAL || distance(c, world.nest) > 12) return false;
  const capacity = NEST_MATERIAL_CAPACITY;
  const candidates = [];
  const consider = (point, kind, source = null, plantTarget = null) => {
    if (!materialAvailable(world, point, kind, source, plantTarget)) return;
    if (isClaimed(world, 'gather', plantTarget ?? point)) return;
    const learned = world.social?.roofMemory;
    const trait = kind === 'leaf' ? 'leafWidth' : 'branchSpread';
    const stock = source === 'tree' || source === 'bush'
      ? (source === 'tree' ? world.trees : world.bushes).find(plant => plant.id === plantTarget.id)?.heritage
      : materialStock(world, point, kind, source)?.store?.materialTraits;
    const preference = learned && stock ? learned.protection * (1 - Math.abs(stock[trait] - learned[trait])) : 0;
    candidates.push({ x: point.x, y: point.y, kind, source, plantTarget,
      score: (capacity - world.nest[nestField(kind)]) / capacity * 3
        - distance(c, point) * 0.35 - distance(world.nest, point) * 0.08 + preference });
  };
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const point = { x: c.x + dx, y: c.y + dy };
      if (Math.abs(dx) + Math.abs(dy) > 6) continue;
      consider(point, 'twig');
    }
  }
  for (const point of plantLeafCandidates(world)) consider(point, 'leaf', point.source, point.plantTarget);
  // 同点では地面の小枝が先。旧居の量は座標ごとの別在庫として扱う。
  for (const nest of world.abandonedNests) {
    if (distance(c, nest) > 6) continue;
    for (const kind of ['leaf', 'twig']) consider(nest, kind, 'abandonedNest');
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) {
    const plannedPath = findPath(world, c, point);
    const homePath = nestBuildingPlan(world, point)?.path;
    if (plannedPath === null || !homePath) continue;
    // 今わかる往復と作業の間に空腹で中断すると見込める採取は始めない。
    // 帰路は採取後に選び直すため、途中の環境変化までは予測しない。
    const workTicks = (plannedPath.length + homePath.length) * 3 + 12 + 24 + c.moveCooldown;
    if (c.hunger + workTicks * 0.035 >= 48) continue;
    if (!start(world, 'gather', point, plannedPath)) continue;
    c.materialKind = point.kind;
    c.gatherSource = point.source;
    c.gatherTarget = point.plantTarget;
    if (!c.path.length) faceGatherTarget(c);
    c.lastBuildTick = world.tick;
    return true;
  }
  return false;
}

function faceCutTarget(character) {
  if (character.cutTarget) character.facing = character.cutTarget.x > character.x ? 'right' : 'left';
}

function faceLightTarget(character) {
  if (character.lightTarget) character.facing = character.lightTarget.x > character.x ? 'right' : 'left';
}

function faceNestTarget(world) {
  const c = world.character;
  if ((isMaterial(c.carrying) || c.intent === 'nestWork')
    && isNestBuildingPoint(world, c) && c.y === world.nest.y - 1) {
    c.facing = 'front';
  }
}

function beginWoodcutting(world) {
  const plan = woodcuttingPlan(world);
  if (!plan || !start(world, 'chop', plan.target, plan.path)) return false;
  const c = world.character;
  c.cutTarget = plan.tree; c.materialKind = 'twig'; c.lastBuildTick = world.tick;
  if (!c.path.length) faceCutTarget(c);
  return true;
}

function beginNestCare(world) {
  const plan = nestCarePlan(world);
  if (!plan || isClaimed(world, 'nestWork', plan.target)
    || !start(world, 'nestWork', plan.target, plan.path)) return false;
  world.character.nestTask = plan.task;
  world.character.lastNestWorkTick = world.tick;
  return true;
}

const observableBush = bush => bush.growth >= 0.45 && bush.vitality >= 0.2 && bush.reserve > 0
  && (bush.phase === 'bud' || bush.phase === 'bloom');

const observableFlower = flower => flower.phase === 'bud' || flower.phase === 'bloom';

function bushViewingGround(world, point) {
  return isWalkable(world, point.x, point.y) && !bushCrowdsPoint(world, point)
    && !world.trees.some(tree => distance(point, tree) === 0)
    && !world.flowers.some(flower => distance(point, flower) === 0);
}

function bushViewingPoints(bush) {
  // 葉塊の外から眺める。背中で株を覆う南側を避け、画面サイズで行動を変えない。
  return [{ x: bush.x - 3, y: bush.y }, { x: bush.x + 3, y: bush.y }, { x: bush.x, y: bush.y - 3 }];
}

function inspectionSubject(world, point, kind, observer = point) {
  if (kind === 'flower') {
    const flower = world.flowers.find(item => item.id === world.character.inspectFlowerId);
    if (!flower || !observableFlower(flower)) return null;
    return flowerViewingPoints(flower).some(view => distance(view, point) === 0) ? flower : null;
  }
  if (kind === 'bush' && bushViewingGround(world, point)) return world.bushes
    .filter(bush => observableBush(bush) && distance(observer, bush) <= 6
      && bushViewingPoints(bush).some(view => distance(view, point) === 0))
    .sort((a, b) => a.id - b.id)[0];
  if (kind === 'nest') {
    return isNestViewingPoint(world.nest, point) && isWalkable(world, point.x, point.y) ? world.nest : null;
  }
  if (kind === 'puddle') {
    // 観察位置の一つ手前に限定して、歩行中や再開時も同じくぼみを確かめる。
    const foot = tileAt(world, point.x, point.y);
    const water = tileAt(world, point.x, point.y + 1);
    return water?.terrain === 'land' && water.puddle >= 0.25
      && water.puddle >= foot.puddle + 0.04 ? { x: point.x, y: point.y + 1 } : null;
  }
  if (kind === 'water') {
    return [{ x: point.x, y: point.y - 1 }, { x: point.x + 1, y: point.y },
      { x: point.x, y: point.y + 1 }, { x: point.x - 1, y: point.y }]
      .find(candidate => tileAt(world, candidate.x, candidate.y)?.terrain === 'water');
  }
  return null;
}

function leisure(world, rain = false) {
  const c = world.character;
  if (world.tick - c.lastLeisureTick < LEISURE_INTERVAL
    && (rain || !(world.social?.invitationUntil > world.tick))) return false;
  const rainPaths = rain ? rainInspectionPaths(world) : null;
  const rainPath = point => rainPaths.get(point.y * world.width + point.x);
  if (c.wetness >= 0.28 && world.weather !== 'rain' && start(world, 'shake', c)) {
    c.lastLeisureTick = world.tick;
    return true;
  }
  const candidates = rain ? [] : socialCandidates(world);
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const point = { x: c.x + dx, y: c.y + dy };
      if (Math.abs(dx) + Math.abs(dy) > 4 || !isWalkable(world, point.x, point.y)) continue;
      if (!inspectionSubject(world, point, 'water') || (rain && !rainPath(point)?.length)) continue;
      candidates.push({ ...point, kind: 'water', score: nextRandom(world) * 2 - distance(c, point) * 0.25 });
    }
  }
  if (!rain && distance(c, world.nest) <= 5) {
    const points = nestViewingPoints(world.nest).filter(point => distance(c, point) <= 4
      && isWalkable(world, point.x, point.y));
    if (points.length) {
      const interest = nextRandom(world) * 2;
      for (const point of points) candidates.push({ ...point, kind: 'nest',
        score: interest - distance(c, point) * 0.25 });
    }
  }
  for (const flower of world.flowers) {
    if (distance(c, flower) > 5) continue;
    const sharing = lightSharingPlans(world, flower);
    if (!sharing.length && !observableFlower(flower)) continue;
    const points = sharing.length ? sharing : flowerViewingPoints(flower).filter(point => distance(c, point) <= 4
      && isWalkable(world, point.x, point.y)
      && !world.flowers.some(other => distance(point, other) === 0)
      && (!rain || rainPath(point)?.length));
    if (!points.length) continue;
    const interest = nextRandom(world) * 2 + flowerPreference(world, flower);
    // 同株の観察と世話を二重登録せず、実経路のある世話だけを同じ興味値で選ぶ。
    for (const point of points) candidates.push({ ...point, kind: sharing.length ? 'shareLight' : 'flower',
      flowerId: flower.id, flowerX: flower.x, flowerY: flower.y,
      score: interest - distance(c, point) * 0.25 });
  }
  for (const bush of world.bushes) {
    if (!observableBush(bush) || distance(c, bush) > 6) continue;
    const points = bushViewingPoints(bush).filter(point => distance(c, point) <= 4
      && bushViewingGround(world, point) && inspectionSubject(world, point, 'bush', c)?.id === bush.id
      && (!rain || rainPath(point)?.length));
    if (!points.length) continue;
    // 候補地点の数で当選率を増やさず、株ごとに一度だけ揺らぎを与える。
    const interest = nextRandom(world) * 2;
    for (const point of points) candidates.push({ ...point, kind: 'bush',
      score: interest - distance(c, point) * 0.25 - (point.y < bush.y ? 0.05 : 0) });
  }
  // 踏み固められていない木陰を優先。直前に一度眺めた場合、約400tickは水たまりを候補から外す。
  if (rain && !isSnowing(world) && repetitionCost(world, 'puddle') < 2 / 3) {
    for (const path of rainPaths.values()) {
      const point = path.at(-1);
      if (!point || !safePuddlePath(world, path)) continue;
      const water = inspectionSubject(world, point, 'puddle');
      if (!water) continue;
      const foot = tileAt(world, point.x, point.y);
      candidates.push({ ...point, kind: 'puddle',
        score: tileAt(world, water.x, water.y).puddle - foot.wear - path.length * 0.1 });
    }
  }
  for (const point of candidates) point.score -= repetitionCost(world, point.task?.kind ?? point.kind);
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) {
    if (point.kind === 'social') {
      if (startSocial(world, point.task, start)) return true;
      continue;
    }
    if (point.kind === 'shareLight') {
      if (!start(world, 'shareLight', point, point.path)) continue;
      c.lightTarget = { id: point.flowerId, x: point.flowerX, y: point.flowerY };
      c.lastLeisureTick = world.tick;
      if (!c.path.length) faceLightTarget(c);
      return true;
    }
    if (!start(world, 'inspect', point, rain ? rainPath(point) : undefined)) continue;
    c.inspectKind = point.kind;
    c.inspectFlowerId = point.kind === 'flower' ? point.flowerId : null;
    c.lastLeisureTick = world.tick;
    return true;
  }
  return false;
}

function eatingPlace(world) {
  const character = world.character;
  const candidates = [];
  const source = character.carryingFrom ?? character;
  const homePreference = (dayInfo(world).phase === '夜' ? 0.24 : 0)
    + (world.weather === 'rain' ? 0.16 : 0)
    + { curious: 0.015, balanced: 0.04, cautious: 0.09 }[world.config.personality];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const center = attempt < 20 ? world.nest : source;
    const point = { x: center.x + randomInt(world, 11) - 5,
      y: center.y + randomInt(world, 11) - 5 };
    if (!isWalkable(world, point.x, point.y) || distance(point, center) < 2
      || distance(point, center) > 6 || distance(point, world.nest) < 2
      || distance(character, point) === 0) continue;
    const tile = tileAt(world, point.x, point.y);
    const room = Math.min(4, ...world.trees.map(tree => distance(point, tree)));
    const score = nextRandom(world) * 1.5 + tile.grass * 0.8 + tile.shade * 0.2
      + room * 0.18 - tile.wear * 0.8 - distance(point, character) * 0.12
      - distance(point, world.nest) * homePreference;
    candidates.push({ ...point, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) if (start(world, 'carry', point)) return;
  if (!start(world, 'carry', world.nest)) start(world, 'carry', character);
}

function findSun(world, requireGain = false) {
  const character = world.character;
  const candidates = [];
  for (let dy = -6; dy <= 6; dy += 1) {
    for (let dx = -6; dx <= 6; dx += 1) {
      const point = { x: character.x + dx, y: character.y + dy };
      if (Math.abs(dx) + Math.abs(dy) > 7 || !isWalkable(world, point.x, point.y)) continue;
      if (requireGain && sunbathGain(world, point) <= 0) continue;
      const tile = tileAt(world, point.x, point.y);
      candidates.push({ ...point, score: (1 - tile.shade) * 6 - distance(character, point) * 0.2
        + tile.grass * 0.2 + familiarity(world, 'sunbathe', point) * 1.2 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) if (start(world, 'sunbathe', candidate)) return true;
  return false;
}

function explore(world) {
  if (tryOuting(world, start)) return;
  if (visitGathering(world, start)) return;
  const character = world.character;
  const activity = world.actor?.traits.activity ?? 0.5;
  const range = { curious: 12, balanced: 9, cautious: 6 }[world.config.personality];
  const radius = Math.round(range * (0.75 + activity * 0.5));
  const candidates = [];
  for (let attempt = 0; attempt < 36; attempt += 1) {
    const point = { x: character.x + randomInt(world, radius * 2 + 1) - radius,
      y: character.y + randomInt(world, radius * 2 + 1) - radius };
    if (!isWalkable(world, point.x, point.y) || distance(character, point) < 2) continue;
    const tile = tileAt(world, point.x, point.y);
    const unfamiliar = neighbors(world, point.x, point.y)
      .filter(neighbor => tileAt(world, neighbor.x, neighbor.y).visits === 0).length;
    const caution = world.config.personality === 'cautious' ? distance(point, world.nest) * 0.055 : 0;
    const crowd = world.actor?.stress > 0.2 ? world.characters.filter(a => distance(a.character, point) <= 3).length : 0;
    candidates.push({ ...point, score: 2 / (1 + tile.visits) + unfamiliar * 0.35
      + nextRandom(world) * 1.4 - distance(character, point) * 0.055 - caution - crowd * 0.7
      + inventionPlaceScore(world, point, tile) });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const point of candidates) if (start(world, 'explore', point)) return;
  start(world, 'explore', character);
}

// 幼体は生きている親、ほかの仲間は近くを歩く同居者を優先する。
// 行き先が長い経路でも少しずつ追い、食事や遊びの誘いを妨げない。
function followCompanion(world, baby) {
  const { actor, character: c } = world;
  if (!actor || world.characters.length < 2 || world.social.invitationUntil > world.tick
    || actor.stress > 0.3 || needsCare(world) || (!baby && nextRandom(world) >= 0.1 + actor.traits.sociality * 0.5)) return false;
  const companions = world.characters.filter(a => a !== actor && a.groupId === actor.groupId);
  const parent = a => baby && actor.parents.includes(a.id);
  const rank = a => distance(c, a.character) - (parent(a) ? 40 : 0);
  companions.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  for (const other of companions) {
    const friend = other.character;
    if (!baby && (distance(c, friend) > 7 || friend.intent !== 'explore' && other.social.task?.kind !== 'stroll')) continue;
    if (baby && stageOf(other) === 'baby') continue;
    const lead = friend.path[2] ?? friend.path.at(-1) ?? friend;
    const points = neighbors(world, lead.x, lead.y)
      .filter(p => !world.characters.some(a => a !== actor && !distance(a.character, p)))
      .sort((a, b) => distance(c, a) - distance(c, b));
    for (const p of points) {
      if (!baby && !distance(c, p)) continue;
      const path = findPath(world, c, p);
      if (!path) continue;
      return start(world, 'explore', path[4] ?? p, path.slice(0, 5));
    }
  }
  return false;
}

function sleep(world) {
  const { nest, character } = world;
  // 寝床の中心が埋まったら、乾いた縁で休む。空いた足場がなければ一緒に眠る。
  if (isClaimed(world, 'sleep', nest)) {
    for (const point of neighbors(world, nest.x, nest.y)) {
      if (surfaceWater(tileAt(world, point.x, point.y)) <= 0.2 && !isClaimed(world, 'sleep', point)
        && start(world, 'sleep', point)) return;
    }
  }
  if (!start(world, 'sleep', nest)) start(world, 'sleep', character);
}

function decide(world) {
  const character = world.character;
  const stage = world.actor ? stageOf(world.actor) : 'adult';
  observe(world);
  if (character.carrying === 'fruit') {
    eatingPlace(world);
    return;
  }
  if (isMaterial(character.carrying)) {
    const plan = nestBuildingPlan(world);
    if (plan && start(world, 'build', plan.target, plan.path)) return;
    returnMaterial(world);
  }
  if (character.hunger < SLEEP_HUNGER_LIMIT
    && (character.energy < (stage === 'elder' ? 40 : 25) || isBedtime(world))) {
    sleep(world);
    return;
  }
  if (character.light < 28 && character.hunger < 83
    && daylight(world) > 0 && findSun(world)) return;
  if (character.hunger >= 48) {
    const cachePlan = foodRetrievalPlan(world);
    if (cachePlan && start(world, 'retrieveFruit', cachePlan.target, cachePlan.path)) return;
    const foodCost = point => distance(character, point)
      - (character.hunger < 80 ? familiarity(world, 'forage', point) * 3 : 0);
    const knownFood = sharedFood(world).filter(memory => memory.fruit >= 1)
      .sort((a, b) => foodCost(a) - foodCost(b) || b.lastSeen - a.lastSeen);
    for (const food of knownFood) {
      if (isClaimed(world, 'forage', food) || isClaimed(world, 'stockForage', food)) continue;
      if (start(world, 'forage', food)) return;
      food.fruit = 0;
    }
    explore(world);
    return;
  }
  if (character.light < 48 && daylight(world) > 0 && findSun(world)) return;
  if (world.weather === 'rain') {
    const refuge = rainRefuge(world);
    if (refuge && start(world, 'shelter', refuge)) return;
    if (nestRoofProtection(world) >= 0.3 && distance(character, world.nest) <= 6
      && start(world, 'shelter', world.nest)) return;
    const shelter = world.trees.filter(tree => tree.growth >= 0.8 && tree.vitality >= 0.35
      && distance(character, tree) <= 6)
      .sort((a, b) => distance(character, a) - distance(character, b));
    for (const tree of shelter) if (start(world, 'shelter', tree)) return;
    if (start(world, 'shelter', world.nest)) return;
  }
  if (tryJoinFire(world, start)) return;
  // 就寝前は昼の作業を始めず、蛍を追うか近くを歩いて過ごす。
  if (dayInfo(world).phase === '夜') {
    if (character.energy >= 88 && world.tick - character.lastLeisureTick >= LEISURE_INTERVAL) {
      for (const plan of socialCandidates(world, true)) if (startSocial(world, plan.task, start)) return;
    }
    explore(world);
    return;
  }
  if (stage === 'baby') {
    if (!followCompanion(world, true) && !leisure(world)) explore(world);
    return;
  }
  if (!needsCare(world) && stage === 'adult') {
    if (beginSplitWork(world, start)) return;
    for (const candidate of relocationCandidates(world)) if (startMove(world, candidate, start)) return;
  }
  if (stage !== 'young' && beginNestCare(world)) return;
  const needsRepairs = world.social && world.nest.comfort < 0.12;
  const gather = () => (stage === 'adult' && beginWoodcutting(world)) || gatherMaterials(world);
  if (needsRepairs && gather()) return;
  if (stage === 'adult' && tryGatherFirewood(world, start)) return;
  if (tryInvention(world, start)) return;
  if (leisure(world) || followCompanion(world, false) || (!needsRepairs && gather())) return;
  const stockPlan = foodStockPlan(world);
  if (stockPlan && start(world, 'stockForage', stockPlan.tree, stockPlan.path)) {
    character.cacheTarget = stockPlan.target;
    character.lastCacheTick = world.tick;
    return;
  }
  explore(world);
}

function move(world) {
  const character = world.character;
  if (character.moveCooldown > 0) {
    character.moveCooldown -= 1;
    return;
  }
  const next = character.path[0];
  if (!next || !isWalkable(world, next.x, next.y) || distance(character, next) !== 1) {
    finish(character);
    return;
  }
  const tile = tileAt(world, next.x, next.y);
  character.path.shift();
  character.previousX = character.x;
  character.previousY = character.y;
  character.facing = next.x > character.x ? 'right' : next.x < character.x ? 'left'
    : next.y > character.y ? 'front' : 'back';
  character.x = next.x;
  character.y = next.y;
  character.moveCooldown = character.energy < 10 || character.hunger > 90 ? 5 : 2;
  if (character.carrying && tile.wear >= 0.25 && crowdAt(world, next) >= 2) {
    character.moveCooldown++;
  }
  tile.visits += 1;
  tile.wear = clamp(tile.wear + FOOTSTEP_WEAR);
  tile.grass = clamp(tile.grass - FOOTSTEP_GRASS_LOSS);
  if (tile.moisture >= 0.7 || surfaceWater(tile) > 0.05) tile.footprints = clamp(tile.footprints + 0.3);
  world.stats.steps += 1;
  observe(world);
  if (!character.path.length) {
    character.action = character.intent === 'carry' ? 'eat' : character.intent;
    character.actionTicks = 0;
    if (character.intent === 'chop') faceCutTarget(character);
    if (character.intent === 'build' || character.intent === 'nestWork') faceNestTarget(world);
    if (character.intent === 'shareLight') faceLightTarget(character);
    if (character.intent === 'gather') faceGatherTarget(character);
  }
}

function updateBody(world) {
  const character = world.character;
  const tile = tileAt(world, character.x, character.y);
  const sleeping = sleepOrBirth(character);
  const sunbathing = character.action === 'sunbathe';
  const sheltering = character.action === 'shelter';
  const warming = isWarming(world, character);
  const hungry = character.hunger > 90;
  const metabolism = world.actor ? 0.8 + world.actor.traits.metabolism * 0.4 : 1;
  character.hunger = clamp(character.hunger + (sleeping ? 0.009 : sunbathing || sheltering || warming ? 0.02 : 0.035) * metabolism, 0, 100);
  const occupants = sleeping && world.actor ? world.characters.filter(a => a.groupId === world.actor.groupId).length : 1;
  const sleepRecovery = (0.22 + (distance(character, world.nest) <= (occupants > 1 ? 1 : 0) ? world.nest.comfort * 0.06 : 0))
    / (1 + Math.max(0, occupants - 3) * 0.15);
  const energyChange = sleeping ? sleepRecovery : sheltering || warming ? 0.065 : sunbathing ? 0.025 : -0.03;
  character.energy = clamp(character.energy + energyChange * (hungry && energyChange > 0 ? 0.6 : 1), 0, 100);
  const sunlight = daylight(world) * (1 - tile.shade);
  const beforeLight = character.light;
  character.light = clamp(character.light + (sunbathing ? sunlight * 0.32 - 0.008
    : sleeping ? -0.005 : sunlight * 0.012 - 0.018), 0, 100);
  const roofProtection = distance(character, world.nest) === 0 ? nestRoofProtection(world)
    : sheltering && nearbyBuilding(world, character, 0)?.usage?.kind === 'shelter' ? 0.8 : 0;
  character.wetness = clamp(character.wetness + (world.weather === 'rain'
    ? (sheltering || sleeping ? 0.0003 : 0.003) * (1 - roofProtection) : -0.0015));
  character.wetness = clamp(character.wetness
    + (tile.shallow ?? 0) * (sheltering || sleeping ? 0.0005 : 0.002));
  if (sunbathing && !character.path.length && character.target && !character.sunbathRecorded) {
    character.sunbathGain = Math.min(100, character.sunbathGain + Math.max(0, character.light - beforeLight));
    if (character.sunbathGain >= SUNBATH_EXPERIENCE_GAIN) {
      rememberSuccess(world, 'sunbathe', character);
      character.sunbathRecorded = true;
    }
  }
  if (sleeping) {
    if (character.action === 'sleep') world.stats.sleptTicks += 1;
    if (distance(character, world.nest) === 0) flattenNest(world);
  }
  if (sunbathing) world.stats.sunbathedTicks += 1;
  if (sheltering) world.stats.rainShelteredTicks += 1;
}

function completeMeal(world) {
  const character = world.character;
  character.carrying = null;
  character.carryingFrom = null;
  character.hunger = clamp(character.hunger - 34, 0, 100);
  character.energy = clamp(character.energy + 4, 0, 100);
  world.stats.meals += 1;
  if (world.seeds.length < MAX_SEEDS) {
    world.seeds.push({ x: character.x, y: character.y, age: 0,
      heritage: inheritHeritage(world, character.fruitHeritage) });
    world.stats.seedsDropped += 1;
    recordEventAt(world, 'meal', `運んだ実を食べ、種が残った（${character.x + 1}, ${character.y + 1}）。`, character);
  } else {
    recordEventAt(world, 'meal', `運んだ実を食べた（${character.x + 1}, ${character.y + 1}）。`, character);
  }
  character.fruitHeritage = null;
  finish(character);
}

export function stepCharacter(world) {
  const character = world.character;
  tickSocial(world);
  fadeExperiences(world);
  updateBody(world);
  updateHomeExperience(world);
  character.actionTicks += 1;
  if (world.tick % 8 === 0) observe(world);
  if (birthAction(character.action)) return;
  if ((character.intent === 'invent' || character.intent === 'shareLight' || character.intent === 'sunbathe')
    && stepInvention(world, { start, move, finish, returnMaterial, repairHome })) return;
  if (stepFriend(world, start, move)) return;
  if (watchBird(world, needsCare)) return;
  if (character.intent === 'lightFire' || character.intent === 'warmByFire') {
    if (stepFire(world, start, move)) return;
    returnMaterial(world);
    finish(character);
    decide(world);
    return;
  }
  if ((character.intent === 'explore' || world.social?.task?.kind === 'stroll') && tryJoinFire(world, start)) return;
  if (character.intent === 'social') {
    stepSocialTask(world, { start, move, finish, needsCare });
    if (!character.target) decide(world);
    return;
  }
  if (['stockForage', 'storeFruit', 'retrieveFruit'].includes(character.intent)) {
    const stocking = character.intent !== 'retrieveFruit';
    const validTarget = character.intent === 'stockForage'
      ? canStoreFruitAt(world, character.cacheTarget) && world.trees.some(tree => tree.x === character.target?.x
        && tree.y === character.target?.y && tree.fruit >= 1)
      : character.intent === 'storeFruit' ? canStoreFruitAt(world, character.target) && character.carrying === 'fruit'
        : foodCacheAt(world, character.target)?.fruits.length > 0;
    if (!validTarget || (stocking && (needsCare(world) || character.energy < 55))) {
      finish(character);
      decide(world);
      return;
    }
  }
  if (character.intent === 'shareLight' && !canContinueLightSharing(world)) {
    finish(character);
    decide(world);
    return;
  }
  const optional = ['gather', 'build', 'inspect', 'shake', 'relocate', 'chop', 'nestWork'].includes(character.intent);
  if (optional && needsCare(world) && !canContinueRainInspection(world)) {
    returnMaterial(world);
    if (character.intent === 'relocate' && world.social) world.social.packed = false;
    finish(character);
    decide(world);
    return;
  }
  if (character.intent === 'nestWork' && !canContinueNestCare(world)) {
    finish(character);
    decide(world);
    return;
  }
  if (character.target && ((character.intent === 'gather'
    && !gatheringAvailable(world))
    || (character.intent === 'chop' && !cuttingAvailable(world))
    || (character.intent === 'inspect' && !inspectionSubject(world, character.target, character.inspectKind))
    || (character.intent === 'relocate' && distance(character, character.target) <= homeObservationRadius(world)
      && !canRelocateTo(world, character.target)))) {
    if (character.intent === 'relocate' && world.social) world.social.packed = false;
    finish(character);
    decide(world);
    return;
  }
  // 寝床へ向かう最後の一歩でも、眠り始める前なら食事を優先する。
  if (character.path.length && character.intent === 'sleep' && character.hunger >= SLEEP_HUNGER_LIMIT) {
    finish(character);
    decide(world);
    return;
  }
  if (character.path.length) {
    move(world);
    return;
  }
  if (character.target) {
    if (character.intent === 'stockForage') {
      if (character.actionTicks < CACHE_WORK_TICKS) return;
      const tree = world.trees.find(item => item.x === character.x && item.y === character.y);
      const destination = character.cacheTarget;
      if (tree?.fruit >= 1 && canStoreFruitAt(world, destination) && start(world, 'storeFruit', destination)) {
        tree.fruit -= 1;
        world.stats.fruitHarvested += 1;
        character.carrying = 'fruit';
        character.fruitHeritage = structuredClone(tree.heritage);
        character.carryingFrom = { x: tree.x, y: tree.y };
        rememberSuccess(world, 'forage', tree);
        rememberChoice(world, 'tree', tree);
        observe(world);
        return;
      }
      finish(character);
    } else if (character.intent === 'storeFruit') {
      if (character.actionTicks < CACHE_WORK_TICKS) return;
      storeCarriedFruit(world);
      finish(character);
    } else if (character.intent === 'retrieveFruit') {
      if (character.actionTicks < CACHE_WORK_TICKS) return;
      retrieveCachedFruit(world);
      finish(character);
    } else if (character.intent === 'nestWork') {
      faceNestTarget(world);
      if (character.actionTicks < NEST_WORK_TICKS) return;
      completeNestTask(world, character.nestTask);
      updateNestComfort(world);
      finish(character);
    } else if (character.intent === 'shareLight') {
      faceLightTarget(character);
      if (character.actionTicks < SHARE_LIGHT_TICKS) return;
      completeLightSharing(world);
      finish(character);
    } else if (character.intent === 'chop') {
      faceCutTarget(character);
      if (character.actionTicks < CUT_TICKS) return;
      completeWoodcutting(world);
      finish(character);
    } else if (character.intent === 'relocate') {
      if (character.actionTicks < 32) return;
      completeRelocation(world);
      finish(character);
    } else if (character.intent === 'gather') {
      faceGatherTarget(character);
      if (character.actionTicks < 12) return;
      const source = character.gatherSource ?? null;
      const plant = source === 'tree' || source === 'bush';
      const origin = plant ? { x: character.gatherTarget.x, y: character.gatherTarget.y }
        : { x: character.x, y: character.y };
      if (plant) {
        const harvested = harvestPlantLeaves(world, source, character.gatherTarget, character);
        if (!harvested) { finish(character); return; }
        character.carriedTraits = harvested.traits;
      } else {
        const stock = materialStock(world, character, character.materialKind, source);
        character.carriedTraits = materialProfile(stock.store);
        if (source === 'abandonedNest') {
          removeNestMaterial(stock.store, character.materialKind, MATERIAL_BUNDLE);
        } else stock.store[stock.field] = Math.max(0, stock.store[stock.field] - MATERIAL_BUNDLE);
      }
      character.carrying = character.materialKind;
      character.carryingFrom = origin;
      world.stats.materialsGathered += 1;
      if (plant) recordEventAt(world, 'leaf-harvest', `${source === 'tree' ? '木' : '花の茂み'}から葉を一束採った（${origin.x + 1}, ${origin.y + 1}）。`,
        origin, source === 'tree' ? { treeId: character.gatherTarget.id } : {});
      if (source === 'abandonedNest') {
        world.abandonedNests = world.abandonedNests.filter(nest => nest.leaves > 0 || nest.twigs > 0);
        recordEventAt(world, 'nest-reuse', `古い寝床（${character.x + 1}, ${character.y + 1}）から${character.materialKind === 'leaf' ? '葉' : '小枝'}を一束取り出した。`, character);
      }
      if (character.fireTarget) {
        if (carryFirewood(world, start)) return;
        returnMaterial(world);
      }
      finish(character);
    } else if (character.intent === 'build') {
      faceNestTarget(world);
      if (character.actionTicks < 24) return;
      if (deliverSplitMaterial(world) || deliverConstruction(world)) {
        finish(character);
        decide(world);
        return;
      }
      repairHome(world);
      finish(character);
    } else if (character.intent === 'inspect') {
      const subject = inspectionSubject(world, character, character.inspectKind);
      if (!subject) {
        finish(character);
        decide(world);
        return;
      }
      character.facing = subject.x > character.x ? 'right' : subject.x < character.x ? 'left'
        : subject.y < character.y ? 'back' : 'front';
      if (character.actionTicks < 20) return;
      world.stats.inspections += 1;
      rememberLeisure(world, character.inspectKind);
      finish(character);
    } else if (character.intent === 'shake') {
      if (character.actionTicks < 8) return;
      character.wetness *= 0.3;
      world.stats.shakes += 1;
      finish(character);
    } else if (character.intent === 'forage') {
      if (character.actionTicks < 12) return;
      const tree = world.trees.find(item => item.x === character.x && item.y === character.y);
      if (tree && tree.fruit >= 1) {
        tree.fruit -= 1;
        world.stats.fruitHarvested += 1;
        character.carrying = 'fruit';
        character.fruitHeritage = structuredClone(tree.heritage);
        character.carryingFrom = { x: tree.x, y: tree.y };
        rememberSuccess(world, 'forage', tree);
        rememberChoice(world, 'tree', tree);
      } else rememberFailure(world, 'forage', character);
      observe(world);
      finish(character);
    } else if (character.intent === 'carry') {
      if (character.actionTicks < 24) return;
      if (character.carrying === 'fruit') completeMeal(world);
      else finish(character);
    } else if (character.intent === 'sleep') {
      if (character.actionTicks === 1) recordEventAt(world, 'sleep', distance(character, world.nest) === 0
        ? '寝床で眠りはじめた。' : 'その場で眠りはじめた。', character);
      if (!readyToWake(world)) return;
      recordWake(world);
      finish(character);
    } else if (character.intent === 'sunbathe') {
      const recharged = character.actionTicks >= 100
        && character.sunbathRecorded && character.light >= (world.weather === 'rain' ? 60 : 74);
      if (!recharged && daylight(world) > 0 && character.light < 88 && character.hunger < 83 && !isBedtime(world)) {
        // 受光できなくなった時だけ、実際に回復できる足場へ歩き直す。
        // 行き先がなければ経過を保ち、同じ場所への再出発を繰り返さない。
        if (character.actionTicks % 20 === 0 && sunbathGain(world) <= 0) {
          findSun(world, true);
        }
        return;
      }
      finish(character);
    } else if (character.intent === 'shelter') {
      // 休んで余裕がある時だけ、実在する近場の対象へ歩く。候補がなければ雨宿りを続ける。
      if (world.weather === 'rain' && [80, 160].includes(character.actionTicks)
        && leaveShelter(world)) return;
      if (world.weather === 'rain' && character.hunger < 55 && character.light > 26
        && character.actionTicks < 180 && !isBedtime(world)) return;
      finish(character);
    } else if (character.actionTicks >= LOOK_AROUND_TICKS) {
      finish(character);
    } else return;
  }
  decide(world);
}
