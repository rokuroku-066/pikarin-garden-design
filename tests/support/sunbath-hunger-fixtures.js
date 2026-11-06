import { createWorld } from '../../src/simulation/world.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';

// 身体更新と行動選択の境界を見る制御配置。自然な天候・木陰の発生とは区別する。
export function hungrySunbath(overrides = {}) {
  const world = createWorld({ seed: '空腹と光回復の切り替え', climate: 'wet', season: 'spring' });
  world.tick = 600;
  world.weather = 'rain';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.6, moisture: 0.75, shade: 0.7, puddle: 0.2, wear: 0, visits: 0 });
  world.trees = [{ id: 0, x: 11, y: 10, growth: 1, vitality: 1, exhaustion: 0, fruit: 4, shape: 1 }];
  initializeTreeStructure(world.trees[0], { overwrite: true });
  world.nextTreeId = 1;
  world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  Object.assign(world.nest, { x: 10, y: 10 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 }, path: [],
    actionTicks: 30, moveCooldown: 0, hunger: 83, energy: 90, light: 20, wetness: 0.5,
    carrying: null, carryingFrom: null, memory: [], experiences: [],
    sunbathGain: 0, sunbathRecorded: false, ...overrides });
  return world;
}

export function memoryStorage(entries = []) {
  const data = new Map(entries);
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
