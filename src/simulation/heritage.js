import { clamp } from '../core/config.js';
import { hashString, nextRandom, randomInt } from '../core/random.js';
import { validColor } from './flower-glow.js';
import { nativeTreeForm, TREE_FORMS } from './vegetation.js';

export const HERITAGE_FIELDS = Object.freeze(['leafWidth', 'branchSpread', 'height', 'flowerCluster']);

const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;

export function validGeneration(value) {
  return Number.isSafeInteger(value) && value >= 0
    || typeof value === 'string' && /^[1-9]\d*$/.test(value) && BigInt(value) > Number.MAX_SAFE_INTEGER;
}

function validPlantTraits(traits) {
  return Number.isInteger(traits?.family) && traits.family >= 0 && traits.family <= 0xffffffff
    && validGeneration(traits.generation) && HERITAGE_FIELDS.every(key => fraction(traits[key]));
}

export function validHeritage(traits) {
  return validPlantTraits(traits) && traits.color === undefined && traits.bloomTime === undefined
    && traits.retention === undefined;
}

export function validFlowerHeritage(traits) {
  return validPlantTraits(traits) && validColor(traits.color)
    && ['any', 'day', 'night'].includes(traits.bloomTime) && fraction(traits.retention);
}

/** 親不明の個体は中立値。架空の家系・過去の世代を補わない。 */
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
  if (kind === 'tree' || kind === 'wild-tree') {
    const form = TREE_FORMS.indexOf(nativeTreeForm(world, entity));
    const n = TREE_FORMS.length;
    // 家系の違いを残しながら、樹形を表す余りだけを合わせる。0 と32ビットの上限を避ける。
    result.family = (1 + result.family % (Math.floor(4294967296 / n) - 1)) * n + form;
  }
  for (const key of HERITAGE_FIELDS) result[key] = 0.15 + hashString(`${source}:${key}`) / 4294967296 * 0.7;
  return result;
}

/** 出生時だけ呼ぶ。最大1形質を小さく変え、他の特徴と系統を保つ。 */
export function inheritHeritage(world, parent) {
  const original = parent?.heritage ?? parent ?? neutralHeritage();
  const generation = BigInt(original.generation ?? 0) + 1n;
  const child = { family: original.family ?? 0,
    generation: generation <= Number.MAX_SAFE_INTEGER ? Number(generation) : String(generation) };
  for (const key of HERITAGE_FIELDS) child[key] = traitValue(original, key);
  if (nextRandom(world) < 0.25) {
    const key = HERITAGE_FIELDS[randomInt(world, HERITAGE_FIELDS.length)];
    child[key] = clamp(child[key] + (nextRandom(world) < 0.5 ? -0.12 : 0.12));
  }
  return child;
}

/** 在庫の混合平均または明示された形質だけを読む。 */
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

/** 落ちた葉は土へ戻し、小枝の特徴は実際の受入量で混ぜる。 */
export function addGroundMaterial(tile, kind, amount, source) {
  if (kind === 'leaf') {
    tile.fertility = clamp(tile.fertility + amount * 0.06);
    return;
  }
  const before = tile.twigs;
  tile.twigs = clamp(before + amount);
  mixMaterial(tile, 'twig', tile.twigs - before, before, source?.heritage);
}

/** 広葉は湿潤向き、細葉は乾燥向きになる小さな適性差。 */
function preferredWater(entity, ideal) {
  return ideal + (traitValue(entity, 'leafWidth') - 0.5) * 0.16;
}

export function heritageWater(entity, moisture, ideal, slope, minimum = 0) {
  return clamp(1 - Math.abs(moisture - preferredWater(entity, ideal)) * slope, minimum, 1);
}

export function flowerMoistureGap(heritage, kind, moisture) {
  return moisture - preferredWater(heritage, [0.34, 0.52, 0.68][kind]);
}

/** 高い/密な株ほど生育費用を払う一方、背丈は木陰下で利点を持つ。 */
export function heritageGrowthFactor(entity, shade = 0) {
  const height = traitValue(entity, 'height') - 0.5;
  const cluster = traitValue(entity, 'flowerCluster') - 0.5;
  return (1 + height * clamp(shade) * 0.25) / (1 + height * 0.10 + cluster * 0.10);
}

export function initializeHeritage(world) {
  for (const [kind, plants] of [['tree', world.trees], ['flower', world.flowers], ['bush', world.bushes]]) {
    for (const plant of plants) plant.heritage = initialHeritage(world, plant, kind);
  }
  for (const entity of [...world.tiles, world.nest]) {
    entity.materialTraits = { leafWidth: 0.5, branchSpread: 0.5 };
  }
  world.character.fruitHeritage = null;
  world.character.carriedTraits = null;
  return world;
}
