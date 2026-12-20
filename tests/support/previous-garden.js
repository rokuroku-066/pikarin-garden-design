import { PREVIOUS_WIDTH, PREVIOUS_HEIGHT } from '../../src/core/config.js';

// 初期配置は地図の拡張前に決まる。旧保存の試料は同じ庭から元の範囲だけを取り出す。
export function previousGarden(world) {
  const tiles = world.tiles.filter((_, i) => i % world.width < PREVIOUS_WIDTH && Math.floor(i / world.width) < PREVIOUS_HEIGHT);
  return { ...world, width: PREVIOUS_WIDTH, height: PREVIOUS_HEIGHT, tiles };
}
