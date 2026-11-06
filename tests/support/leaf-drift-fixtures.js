import { createWorld } from '../../src/simulation/world.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';

/** 移送と保存の境界を検査する世界。自然な頻度/景観の証拠とは区別する。 */
export function leafDriftGarden({ version = SIMULATION_VERSION, gathering = false } = {}) {
  const world = createWorld({ seed: 'independent-leaf-qa-0' });
  world.simulationVersion = version; world.tick = 19; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .2, puddle: 0, grass: .3, shade: 0, fertility: .5,
    litter: 0, twigs: .2, wear: 0, visits: 0, footprints: 0 });
  for (const key of ['trees', 'seeds', 'flowers', 'bushes', 'deadwood', 'abandonedNests']) world[key] = [];
  world.tiles[4 * world.width + world.width - 1].litter = .8;
  world.tiles[4 * world.width + 8].litter = .8;
  if (gathering) {
    const c = world.character, source = { x: c.x + 2, y: c.y };
    world.tiles[source.y * world.width + source.x].litter = .8;
    Object.assign(c, { intent: 'gather', action: 'walk', target: source,
      path: [{ x: c.x + 1, y: c.y }, source], actionTicks: 0,
      materialKind: 'leaf', gatherSource: null, lastDecisionTick: world.tick });
  }
  return world;
}
