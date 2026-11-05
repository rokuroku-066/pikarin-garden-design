import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';

/** 木/倒木を明示配置したfixtureの構築時だけ使う。保存/復元時には補正しない。 */
export function initializeFixtureBranches(world) {
  for (const tree of [...world.trees, ...(world.deadwood ?? [])]) initializeTreeStructure(tree, { overwrite: true });
  return world;
}

/** 旧版の全既存フィールド比較。計算27で追加した枝だけを比較対象から除く。 */
export function withoutTreeBranches(world) {
  const copy = structuredClone(world);
  for (const tree of [...copy.trees, ...(Array.isArray(copy.deadwood) ? copy.deadwood : [])]) delete tree.branches;
  return copy;
}
