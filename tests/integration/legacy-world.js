import { withoutTreeBranches } from '../support/tree-fixtures.js';
import { LEGACY_WIDTH, LEGACY_HEIGHT } from '../../src/core/config.js';

/** 拡張後の世界から旧座標範囲だけを取り出し、旧フィールドの完全一致を比較する。 */
export function legacyArea(world) {
  const result = withoutTreeBranches(world);
  result.tiles = Array.from({ length: LEGACY_HEIGHT }, (_, y) =>
    result.tiles.slice(y * result.width, y * result.width + LEGACY_WIDTH)).flat();
  result.width = LEGACY_WIDTH;
  result.height = LEGACY_HEIGHT;
  return result;
}
