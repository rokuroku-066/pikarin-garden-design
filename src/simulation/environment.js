import { clamp, ENVIRONMENT_INTERVAL, MAX_TREES, MAX_FRUIT, TICKS_PER_DAY } from '../core/config.js';
import { nextRandom } from '../core/random.js';
import { recordEvent } from './events.js';
import { daylight } from './time.js';
import { distance, tileAt, tileIndex } from './spatial.js';

export function updateShade(world) {
  for (const tile of world.tiles) tile.shade = 0;
  for (const tree of world.trees) {
    const radius = tree.growth * 3.5;
    const bounds = Math.ceil(radius);
    for (let dy = -bounds; dy <= bounds; dy += 1) {
      for (let dx = -bounds; dx <= bounds; dx += 1) {
        const tile = tileAt(world, tree.x + dx, tree.y + dy);
        const range = Math.sqrt(dx * dx + dy * dy);
        if (tile && range <= radius) {
          tile.shade = clamp(tile.shade + (1 - range / (radius + 0.5)) * tree.growth * 0.78);
        }
      }
    }
  }
}

export function changeWeather(world) {
  const chance = nextRandom(world);
  const rain = { mild: 0.28, dry: 0.12, wet: 0.5 }[world.config.climate];
  const sun = { mild: 0.48, dry: 0.7, wet: 0.25 }[world.config.climate];
  const weather = chance < rain ? 'rain' : chance < rain + sun ? 'sunny' : 'cloudy';
  if (world.weather !== weather) {
    world.weather = weather;
    recordEvent(world, 'weather', { rain: '雨が降りはじめた。', sunny: '空が晴れた。', cloudy: '雲が広がった。' }[weather]);
  }
}

export function updateEnvironment(world) {
  const light = daylight(world);
  for (const tile of world.tiles) {
    if (tile.terrain === 'water') continue;
    const baseline = { mild: 0.42, dry: 0.23, wet: 0.59 }[world.config.climate];
    const target = clamp(baseline + (tile.shore ? 0.22 : 0) + (world.weather === 'rain' ? 0.29 : 0)
      + tile.shade * 0.06 - light * 0.07);
    tile.moisture = clamp(tile.moisture + (target - tile.moisture) * 0.035);
    tile.wear = clamp(tile.wear - 0.0008 * (0.4 + tile.moisture));
    const capacity = clamp((0.25 + tile.fertility * 0.75) * (1 - tile.shade * 0.7) * (1 - tile.wear));
    tile.grass = clamp(tile.grass + (capacity - tile.grass) * 0.012 * tile.moisture);
    tile.fertility = clamp(tile.fertility + 0.000015 * tile.moisture);
  }

  for (const tree of world.trees) {
    const tile = tileAt(world, tree.x, tree.y);
    const neighbors = world.trees.filter(other => other.id !== tree.id && distance(tree, other) < 4).length;
    const water = clamp(1 - Math.abs(tile.moisture - 0.58) * 1.6, 0.1, 1);
    const room = 1 / (1 + neighbors * 0.35);
    const before = tree.growth;
    tree.growth = clamp(tree.growth + 0.0016 * water * (0.4 + tile.fertility) * room * (0.25 + light));
    if (before < 0.8 && tree.growth >= 0.8) {
      world.stats.matured += 1;
      recordEvent(world, 'growth', `若木が育ち、実をつけられる大きさになった（${tree.x + 1}, ${tree.y + 1}）。`);
    }
    if (tree.growth >= 0.8 && light > 0 && tile.moisture > 0.15 && tile.fertility > 0.12) {
      const gained = Math.min(MAX_FRUIT - tree.fruit, 0.026 * light * water * room * (0.4 + tile.fertility));
      tree.fruit += gained;
      tile.fertility = clamp(tile.fertility - gained * 0.0005);
    }
  }

  const survivors = [];
  for (const seed of world.seeds) {
    seed.age += ENVIRONMENT_INTERVAL;
    const tile = world.tiles[tileIndex(world, seed.x, seed.y)];
    const suitable = tile.terrain === 'land' && tile.moisture >= 0.24 && tile.moisture <= 0.88
      && tile.fertility > 0.24 && tile.wear < 0.48 && tile.shade < 0.7
      && distance(seed, world.nest) > 1
      && world.trees.every(tree => distance(tree, seed) >= 3);
    if (seed.age >= 240 && suitable && world.trees.length < MAX_TREES && nextRandom(world) < 0.06) {
      world.trees.push({ id: world.nextTreeId++, x: seed.x, y: seed.y, growth: 0.06, fruit: 0,
        shape: Math.floor(nextRandom(world) * 4294967296) >>> 0 });
      world.stats.germinations += 1;
      tile.fertility = clamp(tile.fertility - 0.02);
      recordEvent(world, 'sprout', `食べた実の種から芽が出た（${seed.x + 1}, ${seed.y + 1}）。`);
    } else if (seed.age < TICKS_PER_DAY * 12) {
      survivors.push(seed);
    }
  }
  world.seeds = survivors;
  updateShade(world);
}
