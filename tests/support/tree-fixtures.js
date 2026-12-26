import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';

/** 木/倒木を明示配置したfixtureの構築時だけ使う。保存/復元時には補正しない。 */
export function initializeFixtureBranches(world) {
  for (const tree of [...world.trees, ...world.deadwood]) {
    tree.heritage ??= neutralHeritage();
    initializeTreeStructure(tree, { overwrite: true });
  }
  return world;
}
