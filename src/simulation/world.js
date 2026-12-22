import { INITIAL_WIDTH, INITIAL_HEIGHT, SAVE_VERSION, SIMULATION_VERSION, ENVIRONMENT_INTERVAL, normalizeConfig, clamp } from '../core/config.js';
import { hashString, nextRandom, randomInt } from '../core/random.js';
import { stepCharacter, observe } from '../character/behavior.js';
import { updatePersonality } from '../character/personality.js';
import { observeFamilyHabits } from '../character/family-habits.js';
import { updateTreasures } from '../character/treasures.js';
import { updateEnvironment, updateShade, changeWeather } from './environment.js';
import { recordEventAt } from './events.js';
import { distance, isWalkable, reachableIndices, tileIndex } from './spatial.js';
import { initializeGarden } from './ecology.js';
import { expandWorld } from './expansion.js';
import { initializeHomes, initializeNestArchitecture } from './homes.js';
import { initializeTreeStructure } from './tree-structure.js';
import { initializeFlowerLight } from '../character/flower-light.js';
import { initializeHeritage } from './heritage.js';
import { initializeFurnishings } from './nest-furnishing.js';
import { initializeHydrology } from './hydrology.js';
import { initializeDispersal, updateTravellingSeed } from './dispersal.js';
import { initializePollinators, updatePollinators } from './pollinators.js';
import { initializeFireflies, updateFireflies } from './fireflies.js';
import { updateBird } from './birds.js';
import { initializeFoodCaches, updateFoodCaches } from '../character/food-cache.js';
import { initializeProgression } from '../progression/garden.js';
import { applyOperations } from '../progression/operations.js';
import { settleEvents } from '../records/journal.js';
import { actorView } from './actors.js';
import { initializeSeasons, updateSeasons, stepOnSeasonGround } from './seasons.js';
import { initializeFriends, planFriends, updateFriends } from './friends.js';
import { initializeOutings, updateGuest, finishOutings } from './outings.js';
import { initializeSettlements, updateSettlements } from './settlements.js';
import { initialBody, initializePopulation, updatePopulation } from './population.js';
import { initializeLandscape, updateLandscape } from './landscape.js';
import { initializeCoevolution, updateCoevolution } from './coevolution.js';
import { initializeInvention, updateInvention } from '../character/invention.js';
import { noteArrival, updateGatherings } from './gatherings.js';
import { growTrail, fadeLivingLight } from './living-light.js';
export { dayInfo, seasonInfo } from './time.js';

export function createWorld(input = {}) {
  const config = normalizeConfig(input);
  const initialSeed = hashString(config.seed);
  // 初期領域の生成後に周囲を座標別の乱数で埋め、資源の配置と世界の乱数列を保つ。
  const world = {
    version: SAVE_VERSION, simulationVersion: SIMULATION_VERSION,
    id: `garden-${hashString(JSON.stringify(config)).toString(16)}`,
    config, width: INITIAL_WIDTH, height: INITIAL_HEIGHT, tick: 0, rngState: initialSeed,
    tiles: [], trees: [], seeds: [], nest: { x: 15, y: 14 },
    character: initialBody({ x: 15, y: 14 }),
    weather: 'sunny', diary: [], nextTreeId: 0,
    stats: { steps: 0, meals: 0, seedsDropped: 0, germinations: 0, matured: 0,
      sleptTicks: 0, sunbathedTicks: 0, rainShelteredTicks: 0, fruitHarvested: 0, withered: 0, treesFelled: 0 },
  };

  const pond = { x: 23 + randomInt(world, 4), y: 6 + randomInt(world, 4) };
  const radiusX = config.terrain === 'waterside' ? 7 : config.terrain === 'grove' ? 3 : 4;
  const radiusY = config.terrain === 'waterside' ? 8 : 4;
  const richness = { sparse: 0.35, balanced: 0.6, lush: 0.85 }[config.richness];
  for (let y = 0; y < world.height; y += 1) {
    for (let x = 0; x < world.width; x += 1) {
      const pondDistance = ((x - pond.x) / radiusX) ** 2 + ((y - pond.y) / radiusY) ** 2;
      const water = pondDistance < 1 + (nextRandom(world) - 0.5) * 0.17 && distance({ x, y }, world.nest) > 4;
      const fertility = clamp(richness * (0.65 + nextRandom(world) * 0.55));
      const moisture = clamp({ mild: 0.48, dry: 0.3, wet: 0.65 }[config.climate] + nextRandom(world) * 0.12);
      world.tiles.push({ terrain: water ? 'water' : 'land', grass: water ? 0 : fertility * (0.4 + nextRandom(world) * 0.5),
        moisture: water ? 1 : moisture, fertility, wear: 0, visits: 0, shade: 0, shore: false });
    }
  }
  // 孤立した小島を陸の候補から外し、生成時点ですべての資源へ到達できるようにする。
  const reachable = reachableIndices(world, world.nest);
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (!reachable.has(index)) {
      tile.terrain = 'water'; tile.grass = 0; tile.moisture = 1;
    }
    const x = index % world.width;
    tile.shore = tile.terrain === 'land' && [index - world.width, index + world.width,
      ...(x > 0 ? [index - 1] : []), ...(x < world.width - 1 ? [index + 1] : [])]
      .some(neighbor => world.tiles[neighbor]?.terrain === 'water');
  }

  const count = { sparse: 6, balanced: 10, lush: 14 }[config.richness] + (config.terrain === 'grove' ? 6 : 0);
  const addTree = (x, y) => {
    const growth = 0.83 + nextRandom(world) * 0.17;
    const fruit = 1.5 + nextRandom(world) * 2.5;
    const shape = Math.floor(nextRandom(world) * 4294967296) >>> 0;
    world.trees.push({ id: world.nextTreeId++, x, y, growth, fruit, shape,
      vitality: 1, exhaustion: 0.05 + shape / 4294967296 * 0.45 });
    initializeTreeStructure(world.trees.at(-1));
  };
  addTree(11, 13);
  for (let attempt = 0; attempt < 2000 && world.trees.length < count; attempt += 1) {
    const x = 2 + randomInt(world, world.width - 4);
    const y = 2 + randomInt(world, world.height - 4);
    const point = { x, y };
    if (!isWalkable(world, x, y) || distance(point, world.nest) < 4) continue;
    if (world.trees.some(tree => distance(point, tree) < 4)) continue;
    addTree(x, y);
  }
  updateShade(world);
  initializeGarden(world);
  world.tiles[tileIndex(world, world.nest.x, world.nest.y)].visits = 1;
  observe(world);
  recordEventAt(world, 'start', 'ぴかりんが、この庭で暮らしはじめた。', world.character);
  expandWorld(world);
  initializeHomes(world);
  world.deadwood = [];
  world.character.inspectFlowerId = null;
  world.stats.leafHeaps = 0;
  initializeFlowerLight(world);
  initializeHeritage(world);
  initializeNestArchitecture(world);
  updateShade(world);
  initializeFurnishings(world);
  initializeHydrology(world);
  initializeDispersal(world);
  initializePollinators(world);
  initializeFoodCaches(world);
  initializeFireflies(world);
  initializeProgression(world);
  initializePopulation(world);
  initializeSeasons(world);
  initializeFriends(world);
  initializeOutings(world);
  initializeSettlements(world);
  initializeEmergence(world);
  return world;
}

export function initializeEmergence(world) {
  world.squares = [];
  initializeLandscape(world);
  initializeCoevolution(world);
  initializeInvention(world);
}

export function stepWorld(world, count = 1) {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('tick数は0以上の整数にしてください。');
  for (let index = 0; index < count; index += 1) {
    world.tick += 1;
    applyOperations(world);
    if (world.tick % 400 === 0) changeWeather(world);
    updateSeasons(world);
    if (world.tick % ENVIRONMENT_INTERVAL === 0) {
      if (world.simulationVersion >= 64) {
        updateLandscape(world);
        fadeLivingLight(world);
      }
      updateEnvironment(world);
      updateFoodCaches(world);
      if (world.simulationVersion >= 64) updateCoevolution(world);
    }
    updatePollinators(world);
    updateFireflies(world);
    updateBird(world);
    if (world.simulationVersion >= 57) {
      updateGuest(world);
      planFriends(world);
    }
    for (const actor of world.characters) {
      const view = actorView(world, actor);
      // 行動後にほかの子の引っ越しで道が途切れたなら、次の行き先を決める前に落とす。
      if (actor.travellingSeed && !actor.character.path.length) updateTravellingSeed(world, actor, false);
      const steps = world.stats.steps;
      stepCharacter(view);
      updateTreasures(view);
      const moved = world.stats.steps !== steps;
      if (moved && world.simulationVersion >= 57) stepOnSeasonGround(world, actor.character);
      if (moved && world.simulationVersion >= 64) noteArrival(world, actor);
      updatePersonality(view, moved);
      if (moved && world.simulationVersion >= 64) growTrail(world, actor.character);
      updateTravellingSeed(world, actor, moved);
    }
    observeFamilyHabits(world);
    updatePopulation(world);
    if (world.simulationVersion >= 57) {
      updateFriends(world);
      updateSettlements(world);
      finishOutings(world);
    }
    if (world.simulationVersion >= 64) {
      updateGatherings(world);
      updateInvention(world);
    }
    settleEvents(world);
  }
  return world;
}

export function summarizeWorld(world) {
  return {
    trees: world.trees.filter(tree => tree.growth >= 0.8).length,
    seedlings: world.trees.filter(tree => tree.growth < 0.8).length,
    seeds: world.seeds.length,
    flowers: world.flowers.filter(flower => flower.phase === 'bloom').length,
    fruit: world.trees.reduce((sum, tree) => sum + Math.floor(tree.fruit), 0),
    pathTiles: world.tiles.filter(tile => tile.terrain === 'land' && tile.wear >= 0.25).length,
    visitedTiles: world.tiles.filter(tile => tile.visits > 0).length,
  };
}
