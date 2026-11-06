import { createWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';

export const MATERIAL_HOME = Object.freeze({ x: 10, y: 10 });
export const MATERIAL_SOURCE = Object.freeze({ x: 12, y: 10 });
export const materialFields = kind => kind === 'leaf' ? ['leaves', 'litter'] : ['twigs', 'twigs'];

/** 往復と空腹の境界だけを検査する。実地形の変化や自然な頻度とは区別する。 */
export function materialTripGarden({ kind = 'leaf', start = MATERIAL_HOME, source = MATERIAL_SOURCE,
  cooldown = 0, hunger = 5, version } = {}) {
  const world = createWorld({ seed: '地上材の往復と空腹', season: 'spring' });
  if (version !== undefined) world.simulationVersion = version;
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .5, moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  world.trees = []; world.flowers = []; world.bushes = []; world.deadwood = []; world.seeds = [];
  world.abandonedNests = [];
  Object.assign(world.nest, MATERIAL_HOME, { leaves: kind === 'leaf' ? 0 : 2.4,
    twigs: kind === 'twig' ? 0 : 2.4, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, start, { previousX: start.x, previousY: start.y, facing: 'front',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: cooldown,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    lightTarget: null, hunger, energy: 95, light: 95, wetness: 0, memory: [], experiences: [],
    inspectKind: null, inspectFlowerId: null, lastBuildTick: 0, lastLeisureTick: world.tick });
  tileAt(world, source.x, source.y)[materialFields(kind)[1]] = .48;
  updateNestComfort(world);
  return world;
}

export function advanceMaterialCharacter(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
