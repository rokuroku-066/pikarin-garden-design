import { PREVIOUS_WIDTH, PREVIOUS_HEIGHT } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';

// 飛距離の違いで、同じ時刻に同じ相手や花に出会うとは限らない。特定の場面を観測した版で再生する。
export function garden53(config) {
  const world = createWorld(config);
  world.simulationVersion = 53;
  return world;
}

// 繁殖と独立の規則が変わる前の、既知の家系や群れを再生する。
export function garden55(config) {
  const world = createWorld(config);
  world.simulationVersion = 55;
  return world;
}

// 休息後の行き先が変わる前の庭で、決まった時刻の道順や家族を再現する。
export function garden59(config) {
  const world = createWorld(config);
  world.simulationVersion = 59;
  return world;
}

// 初期配置は地図の拡張前に決まる。旧保存の試料は同じ庭から元の範囲だけを取り出す。
export function previousGarden(world) {
  const tiles = world.tiles.filter((_, i) => i % world.width < PREVIOUS_WIDTH && Math.floor(i / world.width) < PREVIOUS_HEIGHT);
  return { ...world, width: PREVIOUS_WIDTH, height: PREVIOUS_HEIGHT, tiles };
}
