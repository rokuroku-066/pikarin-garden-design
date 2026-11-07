import { clamp, MAX_DEADWOOD } from '../core/config.js';
import { tileAt } from './spatial.js';
import { seasonInfo } from './time.js';
import { initializeTreeStructure } from './tree-structure.js';
import { addGroundMaterial } from './heritage.js';

// 枯死時にまとめて置いていた小枝だけを、残った幹の風化へ振り分ける。
const TWIG_YIELD = 0.45;

function releaseWood(world, wood, fraction) {
  const tile = tileAt(world, wood.x, wood.y);
  const amount = TWIG_YIELD * wood.growth * fraction;
  const overflow = Math.max(0, tile.twigs + amount - 1);
  addGroundMaterial(world, tile, 'twig', amount, wood);
  tile.fertility = clamp(tile.fertility + overflow * 0.06);
}

/** 元の木の形と位置を残す。葉・肥沃度・残果の処理は呼び出し元が担当する。 */
export function leaveDeadwood(world, tree, harvestedAmount = 0) {
  if (!Number.isFinite(harvestedAmount) || harvestedAmount < 0 || harvestedAmount > tree.growth * TWIG_YIELD) return null;
  // legacySizeによる旧保存の検証用生成では、従来の即時還元と保存形状を保つ。
  if (!Array.isArray(world.deadwood)) {
    if (harvestedAmount > 0) return null;
    const tile = tileAt(world, tree.x, tree.y);
    tile.twigs = clamp(tile.twigs + tree.growth * TWIG_YIELD);
    return;
  }
  if (tree.growth <= 0 || world.deadwood.some(wood => wood.id === tree.id)) return;
  while (world.deadwood.length >= MAX_DEADWOOD) {
    const oldest = world.deadwood.shift();
    releaseWood(world, oldest, oldest.remaining);
  }
  const { id, x, y, shape, growth } = tree;
  const wood = { id, x, y, shape, growth, remaining: 1 - harvestedAmount / (growth * TWIG_YIELD),
    ...(world.simulationVersion >= 36 && tree.heritage ? { heritage: { ...tree.heritage } } : {}) };
  if (world.simulationVersion >= 27) {
    if (Array.isArray(tree.branches)) wood.branches = tree.branches.map(branch => ({ ...branch }));
    else initializeTreeStructure(wood);
  }
  if (wood.remaining > 0) world.deadwood.push(wood);
  return wood;
}

/** 湿りと暖かさで風化し、実際に失った残量だけを元の根元へ戻す。 */
export function updateDeadwood(world, season = seasonInfo(world)) {
  if (!Array.isArray(world.deadwood) || world.deadwood.length === 0) return;
  const warmth = clamp((season.temperature + 5) / 24, 0.2, 1.4);
  const surviving = [];
  for (const wood of world.deadwood) {
    const tile = tileAt(world, wood.x, wood.y);
    const loss = Math.min(wood.remaining, 0.0007 * (0.35 + tile.moisture * 1.15) * warmth);
    wood.remaining = Math.max(0, wood.remaining - loss);
    releaseWood(world, wood, loss);
    if (wood.remaining > 0) surviving.push(wood);
  }
  world.deadwood = surviving;
}
