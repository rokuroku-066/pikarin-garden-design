import { baseHabitStyle } from '../../src/character/family-habits.js';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { recordEvent } from '../../src/simulation/events.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

// 標準の庭で、両親が初めて光を集め始めたところまで進める。
export function stepToFirstBirth(world) {
  while (!world.population.birth && world.tick < 3 * DAY) stepWorld(world);
  if (!world.population.birth) throw new Error('標準の庭で3日間に子を迎える機会がありませんでした。');
  return world;
}

// 同じ季節に、1号が眺めた花とおじぎを3号が覚えた庭。
export function storyGarden() {
  const world = createWorld({ seed: '家族の記憶', season: 'autumn' });
  world.tick = DAY * DAYS_PER_SEASON;
  recordEvent(world, 'season', '秋の庭', { photo: true, color: '#ffefa1' });
  const previous = structuredClone(world);
  const first = world.characters[0];
  const { x, y } = first.character;
  world.tick *= SEASONS.length;
  const visitor = { ...structuredClone(first), id: 2, origin: 'visitor', bornTick: world.tick - 5 * DAY };
  const child = { ...structuredClone(first), id: 3, origin: 'birth', parents: [1, 2], generation: 1,
    bornTick: world.tick - 3 * DAY, ageTicks: 3 * DAY };
  world.characters.push(visitor, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  const { id, x: fx, y: fy, heritage: { color } } = world.flowers[0];
  for (const [actor, tick] of [[first, world.tick - DAY], [child, world.tick - 60]]) {
    actor.personality.flowerVisits = [{ id, x: fx, y: fy, color, firstTick: tick, lastTick: tick, visits: 1 }];
    actor.personality.practice.bow = baseHabitStyle(world, actor, 'bow').threshold;
  }
  const seenTick = world.tick - DAY + 300, learnedTick = world.tick;
  const { double } = baseHabitStyle(world, first, 'bow');
  child.personality.familyHabits = { bow: { seenTick, learnedTick, parentId: first.id, double, x, y } };
  child.personality.habitMoments = { bow: { learnedTick, x, y, weather: 'sunny',
    lights: Array(child.personality.practice.bow).fill(80), color } };
  return { world, previous, child, first };
}
