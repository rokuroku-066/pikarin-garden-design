import { clamp } from '../core/config.js';
import { hashString, nextRandom, randomInt } from '../core/random.js';

export const HERITAGE_FIELDS = Object.freeze(['leafWidth', 'branchSpread', 'height', 'flowerCluster']);

/** 親不明の旧個体は中立値。架空の家系・過去の世代を補わない。 */
export function neutralHeritage() {
  return { family: 0, generation: 0, leafWidth: 0.5, branchSpread: 0.5, height: 0.5, flowerCluster: 0.5 };
}

export function traitValue(entity, key) {
  const value = (entity?.heritage ?? entity)?.[key];
  return Number.isFinite(value) ? clamp(value) : 0.5;
}

/** 初期配置用。世界の乱数列とは独立し、個体の出生時だけ実行する。 */
export function initialHeritage(world, entity, kind) {
  const source = `${world.config.seed}:heritage:${kind}:${entity.id ?? ''}:${entity.shape ?? ''}:${entity.x}:${entity.y}`;
  const result = { family: hashString(source) || 1, generation: 0 };
  for (const key of HERITAGE_FIELDS) result[key] = 0.15 + hashString(`${source}:${key}`) / 4294967296 * 0.7;
  return result;
}

/** 出生時だけ呼ぶ。最大1形質を小さく変え、他の特徴と系統を保つ。 */
export function inheritHeritage(world, parent) {
  const original = parent?.heritage ?? parent ?? neutralHeritage();
  const child = { family: original.family ?? 0,
    generation: Math.min(Number.MAX_SAFE_INTEGER, (original.generation ?? 0) + 1) };
  for (const key of HERITAGE_FIELDS) child[key] = traitValue(original, key);
  if (nextRandom(world) < 0.25) {
    const key = HERITAGE_FIELDS[randomInt(world, HERITAGE_FIELDS.length)];
    child[key] = clamp(child[key] + (nextRandom(world) < 0.5 ? -0.12 : 0.12));
  }
  return child;
}

/** 在庫の混合平均または明示された形質だけを読む。無関係な旧追加項目を由来と解釈しない。 */
export function materialProfile(entity) {
  const profile = entity?.materialTraits ?? entity;
  const value = key => Number.isFinite(profile?.[key]) ? clamp(profile[key]) : 0.5;
  return { leafWidth: value('leafWidth'), branchSpread: value('branchSpread') };
}

/** 呼出元が実受入量を渡す。満杯・廃棄分や減量だけでは平均を変えない。 */
export function mixMaterial(target, kind, added, before, profile) {
  if (!(added > 0) || !Number.isFinite(added) || !Number.isFinite(before) || before < 0) return;
  const key = kind === 'leaf' ? 'leafWidth' : kind === 'twig' ? 'branchSpread' : null;
  if (!key) return;
  const current = materialProfile(target), source = materialProfile(profile);
  target.materialTraits = { ...current,
    [key]: clamp((current[key] * before + source[key] * added) / (before + added)) };
}

/** 生態系の供給点用。量と特徴を同じ受入量で更新する。 */
export function addGroundMaterial(world, tile, kind, amount, source) {
  // 計算39では地上葉を保持しない。実際の供給分だけ同じ土へ還元する。
  if (world.simulationVersion >= 39 && kind === 'leaf') {
    tile.fertility = clamp(tile.fertility + amount * 0.06);
    return;
  }
  const field = kind === 'leaf' ? 'litter' : 'twigs', before = tile[field];
  tile[field] = clamp(before + amount);
  if (world.simulationVersion >= 36) mixMaterial(tile, kind, tile[field] - before, before, source?.heritage);
}

/** 中立形は従来と一致。広葉は湿潤向き、細葉は乾燥向きになる小さな適性差。 */
export function heritageWater(entity, moisture, ideal, slope, minimum = 0) {
  const leaf = traitValue(entity, 'leafWidth') - 0.5;
  return clamp(1 - Math.abs(moisture - (ideal + leaf * 0.16)) * slope, minimum, 1);
}

/** 高い/密な株ほど生育費用を払う一方、背丈は木陰下で利点を持つ。 */
export function heritageGrowthFactor(entity, shade = 0) {
  const height = traitValue(entity, 'height') - 0.5;
  const cluster = traitValue(entity, 'flowerCluster') - 0.5;
  return (1 + height * clamp(shade) * 0.25) / (1 + height * 0.10 + cluster * 0.10);
}

/** 新規生成/検証済み旧版移行だけで実行。旧版では乱数・既存量を変更しない。 */
export function initializeHeritage(world, { legacy = false } = {}) {
  for (const [kind, entities] of [['tree', world.trees], ['flower', world.flowers], ['bush', world.bushes],
    ['seed', world.seeds], ['deadwood', world.deadwood]]) {
    for (const entity of entities ?? []) {
      if (legacy || !entity.heritage) entity.heritage = legacy || kind === 'seed' || kind === 'deadwood'
        ? neutralHeritage() : initialHeritage(world, entity, kind);
    }
  }
  for (const entity of [...world.tiles, world.nest, ...(world.abandonedNests ?? [])]) {
    if (legacy || !entity.materialTraits) entity.materialTraits = { leafWidth: 0.5, branchSpread: 0.5 };
  }
  if (legacy || world.character.fruitHeritage === undefined) world.character.fruitHeritage = legacy && world.character.carrying === 'fruit' ? neutralHeritage() : null;
  if (legacy || world.character.carriedTraits === undefined) world.character.carriedTraits = legacy && ['leaf', 'twig'].includes(world.character.carrying) ? materialProfile(null) : null;
  return world;
}
