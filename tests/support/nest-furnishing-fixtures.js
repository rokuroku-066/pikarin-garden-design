import { createWorld } from '../../src/simulation/world.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { emptyFurnishings } from '../../src/simulation/nest-furnishing.js';

/** 自然発生頻度とは分けた、生活と材料に余裕のある実行試験用の庭。 */
export function furnishingWorld() {
  const world = createWorld({ seed: '寝床の部位と手入れ', climate: 'dry' });
  world.tick = 600; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  world.abandonedNests = []; world.diary = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .5, wear: 0, puddle: 0, shade: 0, litter: 0, twigs: 0, moisture: .4 });
  Object.assign(world.nest, { x: 10, y: 10, leaves: 1.6, twigs: 1.4,
    furnishings: { ...emptyFurnishings(), loft: .8, order: .8 }, dampExposure: 0 });
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0,
    hunger: 10, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null,
    nestTask: null, lastNestWorkTick: 0, lastBuildTick: world.tick, lastLeisureTick: world.tick,
    lastDecisionTick: world.tick, moveCooldown: 0, memory: [], experiences: [] });
  return world;
}

export function atNestWork(world, task, actionTicks = 0) {
  const point = { x: world.nest.x, y: world.nest.y - 1 };
  Object.assign(world.character, point, { previousX: point.x, previousY: point.y,
    action: 'nestWork', intent: 'nestWork', target: { ...point }, path: [],
    nestTask: task, actionTicks, facing: 'front', lastNestWorkTick: world.tick });
  return world;
}

export function advanceCharacter(world, ticks = 1) {
  for (let i = 0; i < ticks; i++) { world.tick++; stepCharacter(world); }
}
