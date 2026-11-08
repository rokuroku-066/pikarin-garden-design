import { createWorld } from '../../src/simulation/world.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';

/** 採葉と実運搬を、天候/生育更新から分離して検査する。 */
export function plantLeafGarden({ source = 'tree', version = SIMULATION_VERSION } = {}) {
  const world = createWorld({ seed: '植物からの有限な採葉', season: 'spring' });
  world.simulationVersion = version;
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.5, moisture: 0.5, fertility: 0.4, shade: 0, wear: 0, visits: 0,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  const template = source === 'tree' ? world.trees[0] : world.bushes[0];
  const plant = { ...structuredClone(template), id: 0, x: 13, y: 10, growth: 1, vitality: 1,
    ...(source === 'tree' ? { fruit: 0, exhaustion: 0 } : { reserve: 0.8, phase: 'bloom', progress: 0.2 }),
    heritage: { family: 123, generation: 2, leafWidth: 0.85, branchSpread: 0.2, height: 0.5, flowerCluster: 0.5 } };
  if (source === 'tree') initializeTreeStructure(plant, { overwrite: true });
  world.trees = source === 'tree' ? [plant] : [];
  world.bushes = source === 'bush' ? [plant] : [];
  world.flowers = []; world.deadwood = []; world.seeds = []; world.abandonedNests = [];
  Object.assign(world.nest, { x: 10, y: 11, leaves: 0, twigs: 2.4, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'right',
    action: 'explore', intent: 'explore', target: null, path: [], actionTicks: 0, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, gatherTarget: null, cutTarget: null,
    lightTarget: null, nestTask: null, hunger: 5, energy: 95, light: 95, wetness: 0, memory: [], experiences: [],
    inspectKind: null, inspectFlowerId: null, lastBuildTick: 0, lastLeisureTick: world.tick, lastNestWorkTick: world.tick });
  updateNestComfort(world);
  return world;
}

export function advanceLeafCharacter(world, count = 1) {
  for (let i = 0; i < count; i++) { world.tick++; stepCharacter(world); }
}
