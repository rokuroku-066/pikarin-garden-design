import { clamp } from '../core/config.js';
import { distance, tileAt } from './spatial.js';
import { recordEvent } from './events.js';

export const NEST_WORK_TICKS = 24;
export const FURNISHING_CAPACITY = Object.freeze({ pillow: 0.32, mat: 0.24, frame: 0.48, decor: 0.16, roof: 0.48 });
export const FURNISHING_TASKS = Object.freeze(['pillow', 'mat', 'frame', 'decor', 'fluff', 'align', 'reclaim', 'roof']);
const LEAF_PARTS = ['pillow', 'decor', 'roof'];
const LEGACY_LEAF_PARTS = ['pillow', 'decor'];
const TWIG_PARTS = ['mat', 'frame'];
const PORTION = 0.08;
const MIN_REPAIR = 0.04;
const EPSILON = 1e-12;
const PART_NAMES = { pillow: '葉の枕', mat: '入口の敷物', frame: '枝の骨組み', decor: '縁の葉飾り', roof: '葉の屋根' };

export const emptyFurnishings = () => ({ pillow: 0, mat: 0, frame: 0, decor: 0, roof: 0, loft: 0, order: 0 });

/** 参照だけで補完や再抽選をしない。量0の診断描画にも完成部位を作らない。 */
export function furnishingsOf(nest, simulationVersion = 38) {
  const source = nest?.furnishings;
  const result = emptyFurnishings();
  if (!source) return result;
  for (const [key, limit] of Object.entries(FURNISHING_CAPACITY)) {
    if (key === 'roof' && simulationVersion < 38) continue;
    result[key] = Number.isFinite(source[key]) ? clamp(source[key], 0, limit) : 0;
  }
  for (const [keys, total] of [[LEAF_PARTS, nest.leaves], [TWIG_PARTS, nest.twigs]]) {
    const amount = keys.reduce((sum, key) => sum + result[key], 0);
    if (amount > Math.max(0, total ?? 0)) {
      const ratio = Math.max(0, total ?? 0) / amount;
      for (const key of keys) result[key] *= ratio;
    }
  }
  result.loft = Number.isFinite(source.loft) ? clamp(source.loft) : 0;
  result.order = Number.isFinite(source.order) ? clamp(source.order) : 0;
  return result;
}

export function baseNestMaterials(nest, simulationVersion = 38) {
  const f = furnishingsOf(nest, simulationVersion);
  return { leaves: Math.max(0, nest.leaves - f.pillow - f.decor - f.roof),
    twigs: Math.max(0, nest.twigs - f.mat - f.frame) };
}

/** 屋根だけで完全に雨を止めない。支えが減れば、実在する覆いの効きも下がる。 */
export function nestRoofProtection(world, nest = world.nest) {
  if (world.simulationVersion < 38) return 0;
  const f = furnishingsOf(nest);
  return 0.6 * (f.roof / FURNISHING_CAPACITY.roof) * Math.min(1, f.frame / 0.24);
}

// 検証済みの旧保存だけでlegacyを使う。既存の材料から完成した部位を推測しない。
export function initializeFurnishings(world, { legacy = false } = {}) {
  if (legacy || !world.nest.furnishings) world.nest.furnishings = emptyFurnishings();
  if (legacy) for (const nest of world.abandonedNests ?? []) delete nest.furnishings;
  for (const [key, initial] of [['nestTask', null], ['lastNestWorkTick', 0]]) {
    if (legacy || world.character[key] === undefined) world.character[key] = initial;
  }
  for (const key of ['nestFurnishings', 'nestTendings']) {
    if (legacy || world.stats[key] === undefined) world.stats[key] = 0;
  }
  return world;
}

function portionFor(nest, task, simulationVersion) {
  const f = furnishingsOf(nest, simulationVersion);
  return Math.min(PORTION, Math.max(0, FURNISHING_CAPACITY[task] - f[task]));
}

/** 生活・足場・工程時間は行動側で確認し、ここでは現在の実材料だけを判定する。 */
export function canDoNestTask(world, task) {
  if (world.simulationVersion < 37 || !FURNISHING_TASKS.includes(task)) return false;
  if (task === 'roof' && world.simulationVersion < 38) return false;
  const nest = world.nest, f = furnishingsOf(nest, world.simulationVersion), base = baseNestMaterials(nest, world.simulationVersion);
  if (task === 'reclaim') return f.decor > EPSILON
    && (base.leaves < 0.48 || f.order < 0.18);
  if (task === 'fluff') return nest.leaves - f.decor - f.roof >= 0.32 && f.loft < 0.95;
  if (task === 'align') return f.pillow + f.mat + f.frame + f.decor + f.roof > EPSILON && f.order < 0.95;
  if (task === 'roof' && f.frame < 0.24 - EPSILON) return false;
  const portion = portionFor(nest, task, world.simulationVersion);
  // 微小な風化のたびに作業を再開せず、見える量の不足を待つ。
  if (portion < MIN_REPAIR - EPSILON) return false;
  const enoughLeaves = base.leaves - (LEAF_PARTS.includes(task) ? portion : 0) >= 0.48 - EPSILON;
  const enoughTwigs = base.twigs - (TWIG_PARTS.includes(task) ? portion : 0) >= 0.24 - EPSILON;
  if (!enoughLeaves || !enoughTwigs) return false;
  if (task === 'decor') return f.pillow >= FURNISHING_CAPACITY.pillow / 2 - EPSILON
    && f.mat >= FURNISHING_CAPACITY.mat / 2 - EPSILON
    && f.frame >= FURNISHING_CAPACITY.frame / 2 - EPSILON && f.order >= 0.45;
  return true;
}

export function nextNestTask(world) {
  if (world.simulationVersion < 37) return null;
  const f = furnishingsOf(world.nest, world.simulationVersion);
  if (canDoNestTask(world, 'reclaim')) return 'reclaim';
  const parts = ['pillow', 'mat', 'frame'].filter(task => canDoNestTask(world, task));
  // 睡眠で毎日失うふくらみより、実材料で残る部位を先に作る。
  // 同量では固定順。新しい乱数や経過日数で部位を解禁しない。
  parts.sort((a, b) => f[a] / FURNISHING_CAPACITY[a] - f[b] / FURNISHING_CAPACITY[b]);
  if (parts.length) return parts[0];
  if (canDoNestTask(world, 'roof')) return 'roof';
  if (f.order < 0.45 && canDoNestTask(world, 'align')) return 'align';
  if (canDoNestTask(world, 'decor')) return 'decor';
  return f.loft < 0.45 && canDoNestTask(world, 'fluff') ? 'fluff' : null;
}

export function completeNestTask(world, task) {
  if (!canDoNestTask(world, task)) return false;
  const nest = world.nest;
  const f = nest.furnishings ??= emptyFurnishings();
  if (Object.hasOwn(FURNISHING_CAPACITY, task)) {
    f[task] = Math.min(FURNISHING_CAPACITY[task], f[task] + portionFor(nest, task, world.simulationVersion));
    f.loft = clamp(f.loft + (LEGACY_LEAF_PARTS.includes(task) ? 0.08 : 0));
    f.order = clamp(f.order + 0.08);
    world.stats.nestFurnishings = (world.stats.nestFurnishings ?? 0) + 1;
    recordEvent(world, 'nest-furnish', `寝床の材料を組み直し、${PART_NAMES[task]}を作り足した。`);
  } else {
    if (task === 'fluff') f.loft = clamp(f.loft + 0.35);
    if (task === 'align') f.order = clamp(f.order + 0.35);
    if (task === 'reclaim') f.decor = Math.max(0, f.decor - Math.min(PORTION, f.decor));
    world.stats.nestTendings = (world.stats.nestTendings ?? 0) + 1;
    const text = { fluff: '寝床の葉をふくらませた。', align: '寝床の枝と葉の並びを整えた。',
      reclaim: '縁の葉飾りをほどき、寝床の敷き葉に戻した。' }[task];
    recordEvent(world, 'nest-tend', text);
  }
  return true;
}

/** 回収された量の中に部位も含める。総量と内訳を同じ比率で一度だけ減らす。 */
export function removeNestMaterial(nest, kind, amount) {
  const field = kind === 'leaf' ? 'leaves' : kind === 'twig' ? 'twigs' : null;
  if (!field || !Number.isFinite(amount) || amount <= 0) return 0;
  const before = nest[field];
  const accepted = Math.min(before, amount);
  const remaining = Math.max(0, before - accepted);
  if (nest.furnishings) {
    const keys = kind === 'leaf' ? LEAF_PARTS : TWIG_PARTS;
    const ratio = before > 0 ? remaining / before : 0;
    for (const key of keys) if (Object.hasOwn(nest.furnishings, key)) nest.furnishings[key] *= ratio;
    if (field === 'leaves' && remaining === 0) nest.furnishings.loft = 0;
    if (remaining === 0 && nest[field === 'leaves' ? 'twigs' : 'leaves'] === 0) nest.furnishings.order = 0;
  }
  nest[field] = remaining;
  return accepted;
}

/** 部位ごとの実損失を総量からも引く。骨組みは遅く傷むが永続しない。 */
export function weatherNest(world, nest, { abandoned = false } = {}) {
  const rain = world.weather === 'rain';
  const f = furnishingsOf(nest, world.simulationVersion), base = baseNestMaterials(nest, world.simulationVersion);
  const protection = nestRoofProtection(world, nest);
  const leafParts = world.simulationVersion >= 38 ? LEAF_PARTS : LEGACY_LEAF_PARTS;
  let lost = 0;
  for (const [field, keys, dryRate, rate, multipliers] of [
    ['leaves', leafParts, 0.00016, rain ? 0.00055 : 0.00016, { pillow: 1.1, decor: 1.3, roof: 1.5 }],
    ['twigs', TWIG_PARTS, 0.00005, rain ? 0.00015 : 0.00005, { mat: 0.6, frame: 0.25 }],
  ]) {
    const total = nest[field];
    if (!(total > 0)) continue;
    // 乾燥時にも進む風化は残す。屋根と外側の飾りは雨を直接受ける。
    const protectedRate = rain && protection > 0 ? dryRate + (rate - dryRate) * (1 - protection) : rate;
    let loss = Math.min(base[field], protectedRate * base[field] / total);
    for (const key of keys) {
      const partRate = key === 'roof' || key === 'decor' ? rate : protectedRate;
      const partLoss = Math.min(f[key], partRate * f[key] / total * multipliers[key]);
      loss += partLoss;
      if (nest.furnishings) nest.furnishings[key] = Math.max(0, f[key] - partLoss);
    }
    nest[field] = Math.max(0, total - loss);
    lost += loss;
  }
  if (nest.furnishings) {
    // 寝ない旧居も雨で乱れる。乾いた時に自動で手入れ済みには戻さない。
    if (rain) {
      nest.furnishings.loft = clamp(nest.furnishings.loft - 0.004 * (1 - protection));
      nest.furnishings.order = clamp(nest.furnishings.order - 0.003 * (1 - protection));
    }
    if (!(nest.leaves > 0)) nest.furnishings.loft = 0;
    if (!(nest.leaves + nest.twigs > 0)) nest.furnishings.order = 0;
  }
  const tile = tileAt(world, nest.x, nest.y);
  if (tile) tile.fertility = clamp(tile.fertility + lost * 0.06);
  // abandonedは呼び出し元の意図を明示する。消耗速度は現役/旧居で共通。
  return { lost, abandoned };
}

export function flattenNest(world) {
  const c = world.character, f = world.nest.furnishings;
  if (world.simulationVersion < 37 || !f || c.action !== 'sleep'
    || distance(c, world.nest) !== 0 || !(world.nest.leaves > 0)) return;
  const roof = world.simulationVersion >= 38 ? furnishingsOf(world.nest).roof : 0;
  if (!(world.nest.leaves - roof > 0)) return;
  f.loft = clamp(f.loft - 0.00065);
}
