import { TICKS_PER_DAY as DAY, ENVIRONMENT_INTERVAL, clamp } from '../core/config.js';
import { hashString, nextRandom } from '../core/random.js';
import { beginBirthAction, endBirthAction, observe, recordWake, returnMaterial } from '../character/behavior.js';
import { BIRTH_TICKS, WATCH_TICKS, birthOpportunity, sleepOrBirth, validBirth } from '../character/birth.js';
import { initializeSocial } from '../character/social.js';
import { initializeWalks } from '../character/walks.js';
import { initializePersonality } from '../character/personality.js';
import { initializeTreasures } from '../character/treasures.js';
import { favoriteFlower, validVisit } from '../character/flower-memory.js';
import { leaveLegacy } from './living-light.js';
import { learnedFamilyHabits, validFamilyHabits } from '../character/family-habits.js';
import { learnedMoments } from '../character/habit-moments.js';
import { actorName, actorView, bindPrimary, stageOf, ADULT_AGE, ELDER_AGE, NEARBY_RADIUS } from './actors.js';
import { inheritAppearance, validAppearance } from './appearance.js';
import { createGroup, updateGroups, validGroups } from './groups.js';
import { MEALS_PER_DAY, floorWater, foodSources, foragingGrounds, nursery, reserve } from './habitat.js';
import { recordEvent } from './events.js';
import { distance, isWalkable, neighbors, reachableIndices, tileAt } from './spatial.js';
import { surfaceWater } from './hydrology.js';
import { neutralArchitecture, updateNestComfort } from './homes.js';
import { emptyFurnishings } from './nest-furnishing.js';
import { materialProfile } from './heritage.js';
import { dropTravellingSeed } from './dispersal.js';

export const MAX_RESIDENTS = 16;
export const TRAITS = ['metabolism', 'activity', 'sociality', 'independence', 'fertility', 'resilience', 'hue'];
const FOOD_SAMPLE = DAY / 6;
const causes = { age: '寿命を迎え', hunger: '飢えで', crowding: '混み合う暮らしが続いて' };
const position = ({ x, y }) => ({ x, y });

export function initialBody({ x, y }) {
  return {
    x, y, previousX: x, previousY: y, facing: 'front', action: 'explore', intent: 'explore',
    target: null, path: [], hunger: 25, energy: 90, light: 65, carrying: null, carryingFrom: null,
    memory: [], actionTicks: 0, moveCooldown: 0, lastDecisionTick: 0,
    experiences: [], sunbathGain: 0, sunbathRecorded: false,
    gatherSource: null, gatherTarget: null, cutTarget: null, fireTarget: null,
  };
}

// 出生時だけ使用する乱数列。親が似ていてもわずかな変異が残る。
function inheritTraits(state, parents, origin) {
  const traits = {};
  for (const key of TRAITS) {
    if (origin === 'founder') traits[key] = 0.5;
    else if (!parents.length) traits[key] = 0.15 + nextRandom(state) * 0.7;
    else {
      const [a, b] = parents.map(parent => parent.traits[key]);
      const bias = nextRandom(state) < 0.5 ? 0.25 : 0.75;
      const drift = (nextRandom(state) - 0.5) * (nextRandom(state) < 0.1 ? 0.28 : 0.08);
      traits[key] = clamp(a * bias + b * (1 - bias) + drift);
    }
  }
  return traits;
}

function makeActor(world, groupId, origin, parents = []) {
  const p = world.population;
  const id = p.nextId++;
  const traits = inheritTraits(p, parents, origin);
  traits.appearance = inheritAppearance(world.config.seed, id, parents);
  return {
    id, groupId, origin, bornTick: world.tick,
    generation: parents.length ? Math.max(...parents.map(a => a.generation)) + 1 : 0,
    parents: parents.map(a => a.id), traits,
    ageTicks: parents.length ? 0 : ADULT_AGE, lifespan: 11 * DAY + Math.floor(nextRandom(p) * (2 * DAY + 1)),
    health: 100, stress: 0, hungerTicks: 0, restUntil: 0,
  };
}

export function initializePopulation(world) {
  world.population = { nextId: 1, nextGroupId: 2, history: [], samples: [], foodPerHead: 0,
    rngState: hashString(world.config.seed + ':population'), births: 0, arrivals: 0, lastAddition: 0 };
  world.nest.id = 1;
  world.nests = [world.nest];
  world.groups = [createGroup(1)];
  const { character, personality, social, treasures } = world;
  world.characters = [{ ...makeActor(world, 1, 'founder'), character, personality, social, treasures }];
  sampleFood(world);
}

function join(world, group, parents, point) {
  const origin = parents.length ? 'birth' : 'visitor';
  const actor = makeActor(world, group.id, origin, parents);
  actor.character = { ...initialBody(point),
    materialKind: null, inspectKind: null, lastLeisureTick: world.tick, lastBuildTick: world.tick,
    wetness: 0, inspectFlowerId: null, lightTarget: null, fruitHeritage: null, carriedTraits: null,
    nestTask: null, lastNestWorkTick: world.tick, cacheTarget: null, lastCacheTick: world.tick };
  if (parents.length) {
    actor.character.energy = 0;
    actor.character.light = 0;
    for (const parent of parents) {
      const c = parent.character;
      actor.character.energy += c.energy * 0.25;
      actor.character.light += c.light * 0.25;
      c.energy = c.energy * 0.75 - 5;
      c.light *= 0.75;
      parent.restUntil = world.tick + 2 * DAY;
    }
  }
  initializeSocial(actor);
  initializeWalks(actor);
  initializePersonality(actor);
  initializeTreasures(actor);
  world.characters.push(actor);
  observe(actorView(world, actor));
  bindPrimary(world);
  const p = world.population;
  p.lastAddition = world.tick;
  p[parents.length ? 'births' : 'arrivals']++;
  const message = parents.length
    ? actor.parents.map(actorName).join('と') + 'の子、' + actorName(actor.id) + 'が生まれた。'
    : '旅をしていた' + actorName(actor.id) + 'が庭で暮らしはじめた。';
  recordEvent(world, origin, message, { ...position(point), actorId: actor.id, important: true });
  world.progress.saveTick = world.tick;
  return actor;
}

function sampleFood(world) {
  const p = world.population;
  const sources = foodSources(world);
  const stock = sources.reduce((sum, source) => sum + source.stock, 0);
  const dry = world.characters.length ? floorWater(world, world.nest) < 0.45 : !!settlement(world);
  p.samples.push({ tick: world.tick, stock, dry });
  if (p.samples.length > DAY / FOOD_SAMPLE + 1) p.samples.shift();
  p.foodPerHead = stock / Math.max(1, world.characters.length);
  return sources;
}

// 新たな1匹も含めた1日分を残す。収穫・消費後も実が減り続けると余裕が小さくなる。
export function foodMargin(world) {
  const perHead = reserve(world) / (world.characters.length + 1);
  return clamp((perHead - MEALS_PER_DAY) / MEALS_PER_DAY);
}

function settlement(world) {
  const blocked = [...world.trees, ...world.flowers, ...world.bushes,
    ...world.foodCaches, ...(world.settlements ?? [])];
  const available = p => {
    const t = tileAt(world, p.x, p.y);
    return t?.terrain === 'land' && surfaceWater(t) < 0.25
      && !blocked.some(other => !distance(other, p));
  };
  if (available(world.nest)) return position(world.nest);
  for (const index of reachableIndices(world, world.nest)) {
    const p = { x: index % world.width, y: Math.floor(index / world.width) };
    if (available(p)) return p;
  }
  return null;
}

function arrive(world) {
  const p = world.population;
  let group = world.groups[0];
  const suitable = s => s.dry && s.stock >= 3;
  if (group) {
    if (p.samples.length < DAY / FOOD_SAMPLE + 1 || p.samples.filter(suitable).length < 5) return;
  } else {
    // 無人の間は同居者との競合がない。全滅直後の端数も考慮して、半日分の回復を確認する。
    const recent = p.samples.slice(-4);
    if (recent.length < 4 || world.tick - recent[0].tick < DAY / 2 || !recent.every(suitable)) return;
  }
  if (!group) {
    const site = settlement(world);
    if (!site) return;
    group = createGroup(p.nextGroupId++);
    const old = world.abandonedNests.find(n => distance(site, n) === 0);
    if (old) world.abandonedNests.splice(world.abandonedNests.indexOf(old), 1);
    world.nest = { ...site, id: group.nestId, leaves: old?.leaves ?? 0, twigs: old?.twigs ?? 0,
      architecture: old?.architecture ?? neutralArchitecture(), materialTraits: materialProfile(old),
      furnishings: old?.furnishings ?? emptyFurnishings(), comfort: 0, repairs: 0, dampExposure: 0 };
    world.nests.push(world.nest);
    world.groups.push(group);
    updateNestComfort(world);
  }
  const point = neighbors(world, world.nest.x, world.nest.y)
    .find(p => surfaceWater(tileAt(world, p.x, p.y)) < 0.25);
  join(world, group, [], point ?? world.nest);
}

function eligible(world, actor, ahead) {
  const c = actor.character;
  const age = actor.ageTicks + ahead;
  return age >= ADULT_AGE && age < ELDER_AGE && world.tick + ahead >= actor.restUntil && c.energy >= 60 && c.light >= 20
    && c.hunger < 64 && actor.health >= 75 && actor.stress < 0.65 && !c.carrying
    && (!actor.social.task || actor.social.task.kind === 'stroll')
    && !world.invention?.learners.some(row => row.id === actor.id && row.task)
    && c.intent !== 'relocate';
}

export function birthChance(world, a, b) {
  return pairChance(world, a, b);
}

function pairChance(world, a, b, home, ahead = 0) {
  if (a.id === b.id || !eligible(world, a, ahead) || !eligible(world, b, ahead) || distance(a.character, b.character) > 4) return 0;
  const nest = actorView(world, a).nest;
  if (distance(a.character, nest) > 4) return 0;
  const fitness = Math.min(a.health, b.health) / 100 * (1 - Math.max(a.stress, b.stress));
  const fertility = 0.8 + (a.traits.fertility + b.traits.fertility) * 0.2;
  if (home === undefined) home = nursery(world, nest,
    world.characters.filter(other => other.groupId === a.groupId), foragingGrounds(world, foodSources(world)));
  return home ? clamp(foodMargin(world) * home.support * fitness * fertility) : 0;
}

function compareParents(x, y) {
  return y.home.room * y.chance - x.home.room * x.chance
    || y.chance - x.chance || Number(y.a.groupId === y.b.groupId) - Number(x.a.groupId === x.b.groupId)
    || x.steps - y.steps || x.a.restUntil - y.a.restUntil;
}

function beginBirth(world) {
  const p = world.population, list = world.characters;
  if (list.length < 2 || list.length >= MAX_RESIDENTS || world.tick + BIRTH_TICKS - p.lastAddition < DAY
    || !foodMargin(world)) return;
  // 寝床ごとに一度だけ見積もる。子を迎えられない寝床は抽選前に除く。
  const homes = new Map();
  const grounds = foragingGrounds(world, foodSources(world));
  for (const group of world.groups) {
    const members = list.filter(a => a.groupId === group.id);
    homes.set(group.id, nursery(world, actorView(world, members[0]).nest, members, grounds, { preparing: true }));
  }
  const candidates = [];
  for (const a of list) for (const b of list) {
    const home = homes.get(a.groupId);
    const chance = pairChance(world, a, b, home, BIRTH_TICKS);
    if (chance) candidates.push({ a, b, home, chance, steps: distance(a.character, b.character) });
  }
  candidates.sort(compareParents);
  const pair = candidates[0];
  if (!pair || nextRandom(p) >= pair.chance) return;
  const { a, b, home } = pair;
  p.birth = { started: world.tick, parents: [a.id, b.id], childId: null, spot: position(home.spot),
    sleepTicks: [a, b].map(({ character: c }) => c.action === 'sleep' ? c.actionTicks : null) };
  for (const parent of [a, b]) beginBirthAction(actorView(world, parent), 'giveBirth');
}

function advanceBirth(world, sources) {
  const { birth } = world.population;
  const parents = birth.parents.map(id => world.characters.find(a => a.id === id));
  const [a, b] = parents;
  const elapsed = world.tick - birth.started;
  const watching = birth.childId !== null;
  // 仲間の引っ越しや独立で産み場所を離れたら、誕生後でも見守りを終える。
  const nest = a && actorView(world, a).nest;
  const together = parents.every(parent => parent?.character.action === (watching ? 'watchNewborn' : 'giveBirth'))
    && distance(nest, birth.spot) <= 1 && distance(nest, a.character) <= 4
    && distance(a.character, b.character) <= 4;
  if (together && watching && elapsed < BIRTH_TICKS + WATCH_TICKS
    && world.characters.some(child => child.id === birth.childId && child.groupId === a.groupId)) return;
  if (together && !watching) {
    const { group } = actorView(world, a);
    const remaining = BIRTH_TICKS - elapsed;
    const ready = parents.every(parent => eligible(world, parent, remaining));
    if (ready && remaining > 0) return;
    // 環境更新と加齢を反映してから、予約した一組・一か所を再確認する。再抽選はしない。
    if (ready && remaining === 0 && world.characters.length < MAX_RESIDENTS && foodMargin(world)) {
      const members = world.characters.filter(actor => actor.groupId === group.id);
      const grounds = foragingGrounds(world, sources ?? foodSources(world));
      const home = nursery(world, nest, members, grounds, { reserved: birth.spot });
      if (home?.support) {
        parents.forEach((parent, i) => {
          if (birth.sleepTicks[i] !== null) recordWake(actorView(world, parent));
        });
        birth.childId = join(world, group, parents, birth.spot).id;
        for (const parent of parents) beginBirthAction(actorView(world, parent), 'watchNewborn');
        return;
      }
    }
  }
  // 誕生前に中断したときだけ、光を集める前の眠りを続ける。
  parents.forEach((parent, i) => {
    if (parent) endBirthAction(actorView(world, parent), watching ? null : birth.sleepTicks[i]);
  });
  delete world.population.birth;
}

function updateHealth(world, actor) {
  const c = actor.character;
  const dt = ENVIRONMENT_INTERVAL / DAY;
  const starving = c.hunger >= 92;
  actor.hungerTicks = starving ? actor.hungerTicks + ENVIRONMENT_INTERVAL : 0;
  if (!sleepOrBirth(c)) {
    const others = world.characters.filter(other => other !== actor && !sleepOrBirth(other.character)
      && distance(c, other.character) <= NEARBY_RADIUS).length;
    const overload = Math.max(0, others - 3);
    actor.stress = clamp(actor.stress + dt * (overload ? overload * (1.5 - actor.traits.resilience) : -0.55));
  }
  const hungerLoss = actor.hungerTicks >= DAY / 4 ? 90 : 0;
  const stressLoss = Math.max(0, actor.stress - 0.55) * 140;
  const recovery = !starving && !stressLoss ? (sleepOrBirth(c) ? 55 : c.hunger < 48 ? 22 : 0) : 0;
  actor.health = clamp(actor.health + dt * (recovery - hungerLoss - stressLoss), 0, 100);
  if (!actor.health) return hungerLoss >= stressLoss ? 'hunger' : 'crowding';
  return null;
}

function farewell(world, actor, cause) {
  const { character: c, social, id, parents, generation, origin, bornTick, ageTicks, groupId, traits } = actor;
  const tile = tileAt(world, c.x, c.y);
  returnMaterial(actorView(world, actor));
  if (c.carrying === 'fruit' || social.fruit) tile.fertility = clamp(tile.fertility + 0.015);
  if (social.seed) world.flowerSeeds.push({ ...social.seed, ...position(c) });
  dropTravellingSeed(world, actor);
  const flower = favoriteFlower(actor);
  leaveLegacy(world, actor, flower);
  const familyHabits = learnedFamilyHabits(actor);
  const habitMoments = learnedMoments(actor);
  world.population.history.push({ id, parents, generation, origin, bornTick, ageTicks, groupId, traits,
    ...(actor.seedBloom ? { seedBloom: actor.seedBloom } : {}),
    ...(Object.keys(familyHabits).length ? { familyHabits } : {}),
    ...(Object.keys(habitMoments).length ? { habitMoments } : {}),
    ...(flower ? { favoriteFlower: { ...flower } } : {}),
    ...position(c), deathTick: world.tick, cause });
  recordEvent(world, 'death', actorName(id) + 'は' + causes[cause] + '、光に還った。',
    { actorId: id, cause, ...position(c), important: true });
  world.progress.saveTick = world.tick;
}

export function updatePopulation(world) {
  const deaths = [];
  for (const actor of world.characters) {
    actor.ageTicks++;
    if ([DAY, 2 * DAY, 10 * DAY].includes(actor.ageTicks)) {
      const stage = { young: '若体', adult: '成体', elder: '老体' }[stageOf(actor)];
      recordEvent(world, 'stage', actorName(actor.id) + 'が' + stage + 'になった。',
        { ...position(actor.character), actorId: actor.id });
    }
    const cause = actor.ageTicks >= actor.lifespan ? 'age'
      : world.tick % ENVIRONMENT_INTERVAL === 0 ? updateHealth(world, actor) : null;
    if (cause) deaths.push({ actor, cause });
  }
  if (deaths.length) {
    for (const { actor, cause } of deaths) farewell(world, actor, cause);
    world.characters = world.characters.filter(a => !deaths.some(d => d.actor === a));
    if (!world.characters.length) world.population.samples.length = 0;
  }
  updateGroups(world);
  bindPrimary(world);
  const p = world.population;
  const sources = !(world.tick % FOOD_SAMPLE) || !p.samples.length ? sampleFood(world) : null;
  if (p.birth) advanceBirth(world, sources);
  else if (birthOpportunity(world, world.tick + BIRTH_TICKS)) beginBirth(world);
  else if (!(world.tick % DAY) && world.characters.length <= 1 && world.tick - p.lastAddition >= DAY
    && foodMargin(world) && p.samples.at(-1).dry) arrive(world);
}

const count = n => Number.isSafeInteger(n) && n >= 0;
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
export function validPopulation(world) {
  const { population: p, characters, nests, groups } = world;
  if (!p || !Array.isArray(characters) || characters.length > MAX_RESIDENTS
    || !Array.isArray(groups) || !Array.isArray(nests) || groups.length !== nests.length
    || !Array.isArray(p.history) || !Array.isArray(p.samples) || !p.samples.length
    || p.samples.length > DAY / FOOD_SAMPLE + 1 || !Number.isFinite(p.foodPerHead) || p.foodPerHead < 0
    || p.samples.some((s, i) => !count(s.tick) || s.tick > world.tick || !count(s.stock)
      || typeof s.dry !== 'boolean' || (i && s.tick <= p.samples[i - 1].tick))
    || ![p.nextId, p.nextGroupId, p.arrivals, p.births, p.rngState, p.lastAddition].every(count)
    || p.rngState > 0xffffffff || p.lastAddition > world.tick || p.nextId !== characters.length + p.history.length + 1
    || p.births + p.arrivals + 2 !== p.nextId) return false;
  const groupIds = new Set(groups.map(g => g.id));
  if (groupIds.size !== groups.length || groups.some(g => !count(g.id) || g.id < 1 || g.id >= p.nextGroupId
    || g.nestId !== g.id || !nests.some(n => n.id === g.nestId) || !characters.some(a => a.groupId === g.id))) return false;
  // 死因と死亡時刻は履歴だけにある。家系で参照する前に生きている個体と区別する。
  if (characters.some(a => a.cause !== undefined || a.deathTick !== undefined)) return false;
  const all = new Map([...characters, ...p.history].map(a => [a.id, a]));
  if (all.size !== characters.length + p.history.length) return false;
  for (const a of all.values()) {
    if (!count(a.id) || !a.id || a.id >= p.nextId || !count(a.ageTicks) || !count(a.bornTick)
      || a.bornTick > world.tick || !count(a.groupId) || !a.groupId || a.groupId >= p.nextGroupId
      || !TRAITS.every(key => fraction(a.traits?.[key])) || !count(a.generation)
      || !validAppearance(a)
      || !['founder', 'visitor', 'birth'].includes(a.origin) || (a.id === 1) !== (a.origin === 'founder')
      || !Array.isArray(a.parents) || a.parents.length !== (a.origin === 'birth' ? 2 : 0)
      || new Set(a.parents).size !== a.parents.length || a.parents.some(id => !all.has(id)
        || id >= a.id || all.get(id).bornTick > a.bornTick || all.get(id).deathTick <= a.bornTick)
      || a.generation !== Math.max(-1, ...a.parents.map(id => all.get(id).generation)) + 1
      || !validFamilyHabits(world, a, all)) return false;
  }
  if (p.history.some(a => !count(a.deathTick) || a.deathTick > world.tick || a.deathTick < a.bornTick
    || (a.favoriteFlower !== undefined && !validVisit(world, a, a.favoriteFlower))
    || !Object.hasOwn(causes, a.cause) || !count(a.x) || !count(a.y) || !isWalkable(world, a.x, a.y))) return false;
  if (characters.some((a, i) => (i && a.id <= characters[i - 1].id) || !groupIds.has(a.groupId)
    || !count(a.lifespan) || a.lifespan < 11 * DAY || a.lifespan > 13 * DAY || a.ageTicks >= a.lifespan
    || !count(a.restUntil) || a.restUntil > world.tick + 2 * DAY || !count(a.hungerTicks)
    || !Number.isFinite(a.health) || a.health <= 0 || a.health > 100 || !fraction(a.stress))) return false;
  return validGroups(world) && validBirth(world);
}
