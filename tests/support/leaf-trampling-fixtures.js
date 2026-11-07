import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';

/** 実一歩の葉/土と新規採取の境界だけを確認する制御配置。 */
export function tramplingGarden({ litter = .5, fertility = .4, version = SIMULATION_VERSION } = {}) {
  const world = createWorld({ seed: '一歩の落葉と土', season: 'spring' });
  world.simulationVersion = version; world.tick = 601; world.weather = 'sunny';
  // 採取と一歩の量だけを検査し、仕立ての開始は別試験に分ける。
  world.character.lastNestWorkTick = world.tick;
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = []; world.abandonedNests = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .5,
    moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 10, y: 10, leaves: 0, twigs: 2.4, repairs: 0, comfort: .84, dampExposure: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'right',
    action: 'walk', intent: 'explore', target: { x: 11, y: 10 }, path: [{ x: 11, y: 10 }],
    hunger: 15, energy: 95, light: 95, wetness: 0, actionTicks: 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    lightTarget: null, inspectKind: null, inspectFlowerId: null, lastBuildTick: 0,
    lastLeisureTick: world.tick, memory: [], experiences: [] });
  Object.assign(tileAt(world, 11, 10), { litter, fertility });
  return world;
}

export function advanceTramplingCharacter(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}

export function clearTramplingPlan(world, atSource = false) {
  Object.assign(world.character, { action: 'explore', intent: 'explore', target: null, path: [] });
  if (atSource) Object.assign(world.character, { x: 11, previousX: 11 });
  return world;
}
