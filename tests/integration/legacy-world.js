import { withoutTreeBranches } from '../support/tree-fixtures.js';
import { LEGACY_WIDTH, LEGACY_HEIGHT } from '../../src/core/config.js';

/** 拡張後の世界から旧座標範囲だけを取り出し、旧フィールドの完全一致を比較する。 */
export function legacyArea(world) {
  const result = withoutTreeBranches(world);
  // 計算30の新3項目だけを旧schemaへの投影から除く。旧項目は引き続き全比較する。
  for (const flower of result.flowers ?? []) delete flower.lightReserve;
  delete result.character.lightTarget;
  delete result.stats.lightGifts;
  result.tiles = Array.from({ length: LEGACY_HEIGHT }, (_, y) =>
    result.tiles.slice(y * result.width, y * result.width + LEGACY_WIDTH)).flat();
  result.width = LEGACY_WIDTH;
  result.height = LEGACY_HEIGHT;
  return result;
}
