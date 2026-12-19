import { clamp, ENVIRONMENT_INTERVAL, MAX_ABANDONED_NESTS, NEST_MATERIAL_CAPACITY,
  FOOTSTEP_WEAR, FOOTSTEP_GRASS_LOSS } from '../core/config.js';
import { distance, tileAt, isWalkable, ornamentAt } from './spatial.js';
import { recordEvent } from './events.js';
import { materialProfile, mixMaterial } from './heritage.js';
import { emptyFurnishings, furnishingsOf, weatherNest } from './nest-furnishing.js';
import { surfaceWater } from './hydrology.js';
import { distanceToHome } from './actors.js';

const homeWater = (world, tile) => world.simulationVersion >= 40 ? surfaceWater(tile) : tile?.puddle ?? 0;

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const neutralArchitecture = () => ({ generation: 0, rim: [0, 0, 0, 0],
  weave: 0.5, aspect: 0.5, wet: [0, 0, 0, 0] });

export function initializeNestArchitecture(world) {
  for (const nest of [world.nest, ...(world.abandonedNests ?? [])]) {
    if (!nest.architecture) nest.architecture = neutralArchitecture();
  }
  return world;
}

/** 実際に組み込んだ材料と、その場所で経験した濡れから配置を更新する。 */
export function recordNestRepair(world, kind, profile, amount) {
  if (world.simulationVersion < 36 || !(amount > 0)) return;
  const a = world.nest.architecture ??= neutralArchitecture();
  const material = materialProfile({ materialTraits: profile });
  const wettest = Math.max(...a.wet);
  const side = wettest >= 0.08 ? a.wet.indexOf(wettest) : a.rim.indexOf(Math.min(...a.rim));
  // 有限な補修を各辺へ振り分ける。使われない配置は徐々に弱まり、全辺最大に固定しない。
  a.rim = a.rim.map((value, index) => clamp(index === side ? value + amount * 0.65 : value * 0.97));
  const rate = Math.min(0.2, amount * 0.65);
  if (kind === 'twig') a.weave = clamp(a.weave + (material.branchSpread - a.weave) * rate);
  if (kind === 'leaf') a.aspect = clamp(a.aspect + (material.leafWidth - a.aspect) * rate);
}

// 旧保存の検査・初期化では、その版の材料上限を使う。
export const nestMaterialCapacity = world => world.simulationVersion >= 19 ? NEST_MATERIAL_CAPACITY : 1;

// 過去の濡れや移転は推測しない。新規生成時に呼ぶ。
export function initializeHomes(world) {
  world.nest.dampExposure ??= 0;
  world.abandonedNests ??= [];
  world.stats.nestMoves ??= 0;
  return world;
}

export function updateNestComfort(world) {
  const wet = homeWater(world, tileAt(world, world.nest.x, world.nest.y));
  const f = world.simulationVersion >= 37 ? furnishingsOf(world.nest, world.simulationVersion) : emptyFurnishings();
  // 飾りは睡眠を回復させない。葉の手入れと枕は実在量にだけ小さく作用する。
  const floorLeaves = world.nest.leaves - f.decor - f.roof;
  const amount = floorLeaves * 0.65 + world.nest.twigs * 0.35
    + Math.min(floorLeaves, 0.8) * f.loft * 0.04 + f.pillow * f.order * 0.08;
  const rim = world.simulationVersion >= 36 && world.nest.architecture
    ? world.nest.architecture.rim.reduce((sum, value) => sum + value, 0) / 4 : 0;
  // 縁は濡れの負担を軽減する一方、同じ敷面の快適さに余分な材料が要る。
  world.nest.comfort = clamp(amount / (1 + rim * 0.25))
    * (1 - wet * (1 - rim * 0.35 * clamp(amount)) * 0.5);
}

export const homeObservationRadius = world => world.config.personality === 'curious' ? 7 : 6;

export function updateHomeExperience(world) {
  if (!Number.isFinite(world.nest.dampExposure) || world.tick % ENVIRONMENT_INTERVAL !== 0
    || distance(world.character, world.nest) > 2) return;
  // 同じ寝床で複数が雨を観測しても1回分。
  if (world.group) {
    if (world.group.observedAt === world.tick) return;
    world.group.observedAt = world.tick;
  }
  const wet = homeWater(world, tileAt(world, world.nest.x, world.nest.y));
  world.nest.dampExposure = clamp(world.nest.dampExposure + (wet - world.nest.dampExposure) * 0.015);
  if (world.simulationVersion >= 36) {
    const a = world.nest.architecture ??= neutralArchitecture();
    for (let side = 0; side < SIDES.length; side++) {
      const [dx, dy] = SIDES[side];
      const neighbor = tileAt(world, world.nest.x + dx, world.nest.y + dy);
      const observed = neighbor?.terrain === 'land' ? homeWater(world, neighbor) : wet;
      a.wet[side] = clamp(a.wet[side] + (observed - a.wet[side]) * 0.015);
    }
  }
}

export function canRelocateTo(world, point) {
  if (!point || !(world.nest.dampExposure >= 0.55) || !isWalkable(world, point.x, point.y)
    || distanceToHome(world, point) < 4 || world.groups?.some(g => g.split && distance(point, g.split) < 4)) return false;
  if (ornamentAt(world, point) || restingPlace(world, point)
    || world.foodCaches?.some(cache => !distance(cache, point))) return false;
  const tile = tileAt(world, point.x, point.y);
  if (homeWater(world, tile) > 0.22 || world.nest.dampExposure - homeWater(world, tile) < 0.35
    || tile.grass <= 0.15 || tile.wear >= 0.55 || tile.stone) return false;
  return ![...world.trees, ...world.flowers, ...world.bushes].some(plant => distance(plant, point) === 0);
}

export function relocationCandidates(world) {
  if (!(world.nest.dampExposure >= 0.55) || world.character.carrying !== null) return [];
  if (world.group?.split || world.characters?.some(other => other.groupId === world.actor?.groupId
    && other !== world.actor && (other.character.intent === 'relocate' || other.social.task?.kind === 'pack'))) return [];
  const c = world.character, radius = homeObservationRadius(world), candidates = [];
  const food = c.memory.filter(memory => memory.fruit >= 1);
  const suggestion = world.social?.suggestion;
  const consider = point => {
    if (!canRelocateTo(world, point)) return;
    const tile = tileAt(world, point.x, point.y);
    // 到着時の自分の一歩だけで候補が不適格になる行き来を避ける。
    if (distance(c, point) > 0 && (tile.grass - FOOTSTEP_GRASS_LOSS <= 0.15
      || tile.wear + FOOTSTEP_WEAR >= 0.55)) return;
    const foodDistance = Math.min(12, ...food.map(memory => distance(point, memory)));
    const familiar = world.social?.lastVisit;
    const preference = (suggestion && distance(suggestion, point) === 0 ? 0.35 : 0)
      + (familiar && distance(familiar, point) <= 3 ? 0.12 : 0);
    candidates.push({ ...point, score: -homeWater(world, tile) * 3 + tile.grass * 0.15
      - distance(c, point) * 0.045 - foodDistance * 0.012 + preference });
  };
  if (suggestion && distance(c, suggestion) > radius) consider(suggestion);
  for (let dy = -radius; dy <= radius; dy += 1) for (let dx = -radius; dx <= radius; dx += 1) {
    if (Math.abs(dx) + Math.abs(dy) <= radius) consider({ x: c.x + dx, y: c.y + dy });
  }
  return candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
}

// 旧居の整理や独立の中断時は、残材をその場所だけへ戻す。満杯分は土へ還元する。
export function returnNestMaterials(world, nest) {
  const tile = tileAt(world, nest.x, nest.y);
  for (const [source, field] of [['leaves', 'litter'], ['twigs', 'twigs']]) {
    if (world.simulationVersion >= 39 && source === 'leaves') {
      tile.fertility = clamp(tile.fertility + nest.leaves * 0.06);
      continue;
    }
    const total = tile[field] + nest[source];
    const surplus = Math.max(0, total - 1);
    if (world.simulationVersion >= 36) mixMaterial(tile, source === 'leaves' ? 'leaf' : 'twig',
      Math.min(nest[source], 1 - tile[field]), tile[field], materialProfile(nest));
    tile[field] = clamp(total);
    tile.fertility = clamp(tile.fertility + surplus * 0.06);
  }
}

export function restingPlace(world, point) {
  if (world.characters) return world.characters.some(a => a.social?.rest && !distance(a.social.rest, point));
  return Boolean(world.social?.rest && !distance(world.social.rest, point));
}

export function abandonNest(world, previous) {
  if (previous.leaves > 0 || previous.twigs > 0) {
    world.abandonedNests.push({ x: previous.x, y: previous.y, leaves: previous.leaves, twigs: previous.twigs,
      ...(world.simulationVersion >= 36 ? { architecture: structuredClone(previous.architecture ?? neutralArchitecture()),
        materialTraits: materialProfile(previous) } : {}),
      ...(world.simulationVersion >= 37 && previous.furnishings
        && Object.values(previous.furnishings).some(value => value > 0)
        ? { furnishings: structuredClone(previous.furnishings) } : {}) });
  }
  while (world.abandonedNests.length > MAX_ABANDONED_NESTS) {
    const index = world.abandonedNests.findIndex(nest => !restingPlace(world, nest));
    returnNestMaterials(world, world.abandonedNests.splice(index, 1)[0]);
  }
}

// 旧住所への作業だけ取り消す。運んでいる食料と材料は次の判断で使えるよう手元に残す。
export function changeHome(actor) {
  const { character: c, social: s, personality, treasures } = actor;
  s.supplied = s.packed = false;
  s.suggestion = null;
  treasures.viewing = null;
  if (personality.gesture?.kind === 'pillow') personality.gesture = null;
  if (['pack', 'deliver'].includes(s.task?.kind)) {
    if (s.fruit) {
      c.carrying = 'fruit';
      c.carryingFrom = { x: s.fruit.x, y: s.fruit.y };
      c.fruitHeritage = s.fruit.heritage;
      s.fruit = null;
    }
    s.task = null;
  } else if (!['build', 'nestWork', 'relocate'].includes(c.intent)
    && !(c.intent === 'sleep' && c.path.length) && c.inspectKind !== 'nest') return;
  c.nestTask = c.inspectKind = c.target = null;
  c.action = 'rest';
  c.intent = 'explore';
  c.path = [];
  c.actionTicks = 0;
  delete c.shortcut;
}

export function completeRelocation(world) {
  const c = world.character;
  if (c.intent !== 'relocate' || !c.target || c.path.length || c.carrying !== null
    || distance(c, c.target) !== 0 || !canRelocateTo(world, c.target)) return false;
  const previous = world.nest;
  const reusable = world.abandonedNests.find(nest => distance(nest, c.target) === 0);
  // 再利用する跡を先に外す。同じ材料を新居と旧居へ二重に残さない。
  world.abandonedNests = world.abandonedNests.filter(nest => nest !== reusable);
  abandonNest(world, previous);
  world.nest = { x: c.x, y: c.y, leaves: reusable?.leaves ?? 0, twigs: reusable?.twigs ?? 0,
    repairs: 0, comfort: 0, dampExposure: 0 };
  if (previous.id !== undefined && world.nests) {
    // 単体試験など、個体ビューを介さず呼ぶ場合にも同じ住所を反映する。
    if (!world.actor) {
      world.nest.id = previous.id;
      world.nests[world.nests.indexOf(previous)] = world.nest;
    }
    for (const other of world.characters) {
      if (other.groupId === previous.id && other.character !== c) changeHome(other);
    }
  }
  if (world.simulationVersion >= 36) {
    const previousDesign = previous.architecture ?? neutralArchitecture();
    const a = structuredClone(previousDesign);
    a.generation = Math.min(Number.MAX_SAFE_INTEGER, a.generation + 1);
    a.wet = [0, 0, 0, 0];
    // 再利用先の実在する縁も残す。空き地では前居の組み方だけを継承する。
    if (reusable?.architecture) {
      const retained = clamp((reusable.leaves + reusable.twigs) / (2 * nestMaterialCapacity(world)));
      a.rim = a.rim.map((value, side) => value * (1 - retained) + reusable.architecture.rim[side] * retained);
      for (const key of ['aspect', 'weave']) a[key] = a[key] * (1 - retained) + reusable.architecture[key] * retained;
    }
    world.nest.architecture = a;
    world.nest.materialTraits = materialProfile(reusable);
  }
  if (world.simulationVersion >= 37) world.nest.furnishings = reusable?.furnishings
    ? structuredClone(reusable.furnishings) : emptyFurnishings();
  updateNestComfort(world);
  world.stats.nestMoves += 1;
  const s = world.social;
  const movedFlower = s?.packed && s.decoration;
  if (s) {
    if (s.suggestion && distance(c, s.suggestion) > 0) {
      s.response = { kind: 'other-home', until: world.tick + 20 };
    }
    s.suggestion = null;
    s.packed = false;
    s.supplied = false;
  }
  recordEvent(world, 'nest-move', `寝床を（${previous.x + 1}, ${previous.y + 1}）から（${c.x + 1}, ${c.y + 1}）へ移した。`
    + (movedFlower ? 'もらったお花もいっしょ！' : ''), s ? {
      x: c.x, y: c.y, previousNest: structuredClone(previous), important: true, photo: true,
      ...(movedFlower ? { flowerId: movedFlower.id } : {}),
    } : {});
  return true;
}

export function updateAbandonedNests(world) {
  if (!Array.isArray(world.abandonedNests)) return;
  const rain = world.weather === 'rain';
  const capacity = nestMaterialCapacity(world);
  for (const nest of world.abandonedNests) {
    if (restingPlace(world, nest)) continue;
    if (world.simulationVersion >= 37) {
      weatherNest(world, nest, { abandoned: true });
      continue;
    }
    const leafLoss = Math.min(nest.leaves, rain ? 0.00055 : 0.00016);
    const twigLoss = Math.min(nest.twigs, rain ? 0.00015 : 0.00005);
    nest.leaves = clamp(nest.leaves - leafLoss, 0, capacity);
    nest.twigs = clamp(nest.twigs - twigLoss, 0, capacity);
    const tile = tileAt(world, nest.x, nest.y);
    tile.fertility = clamp(tile.fertility + (leafLoss + twigLoss) * 0.06);
  }
  world.abandonedNests = world.abandonedNests.filter(nest => nest.leaves > 0 || nest.twigs > 0);
}
