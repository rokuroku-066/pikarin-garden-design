import test from 'node:test';
import assert from 'node:assert/strict';
import { ambienceLevels } from '../../src/audio/ambience.js';
import { actorView } from '../../src/simulation/actors.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { storyGarden } from '../support/story-garden.js';

test('昼の鳥は近づくと少し大きくなり、夜や雨雪には鳴かない', () => {
  const world = createWorld();
  world.tick = 500;
  const morning = ambienceLevels(world);
  world.bird = { x: world.character.x + 1, y: world.character.y };
  assert.ok(morning.birds > 0 && morning.birds < ambienceLevels(world).birds);
  world.tick = 1600;
  assert.equal(ambienceLevels(world).birds, 0);
  world.tick = 500;
  world.weather = 'rain';
  const wet = ambienceLevels(world);
  assert.equal(wet.birds, 0);
  assert.ok(wet.rain > 0);
  world.character.action = 'shelter';
  assert.ok(ambienceLevels(world).rain < wet.rain);
  world.config.season = 'winter';
  const snow = ambienceLevels(world);
  assert.equal(snow.rain, 0);
  assert.equal(snow.birds, 0);
  assert.ok(snow.leaves > 0 && snow.leaves < morning.leaves);
});

test('見守る子の位置と行動に合わせ、風景に寄る間はその地点を使う', () => {
  const { world } = storyGarden();
  const other = actorView(world, world.characters[1]);
  const point = { x: 0, y: 0 };
  Object.assign(world.character, { x: 0, y: 2, action: 'rest' });
  Object.assign(other.character, { x: 1, y: 0, action: 'rest' });
  world.tiles[0].shallow = .5;
  const shallow = ambienceLevels(other).water;
  world.tiles[0].terrain = 'water';
  const shore = ambienceLevels(other);
  assert.ok(shallow > 0 && shore.water > shallow);
  assert.ok(shore.water > ambienceLevels(world).water);
  const pond = ambienceLevels(other, point);
  assert.ok(pond.water > shore.water);
  other.character.action = 'sleep';
  const sleeping = ambienceLevels(other);
  assert.ok(sleeping.water < shore.water && sleeping.leaves < shore.leaves);
  assert.deepEqual(ambienceLevels(other, point), pond);
  assert.equal(ambienceLevels(other, { x: 47, y: 35 }).water, 0);
});

test('近くの木と燃えている火に反応し、火を囲むと火の音が強くなる', () => {
  const world = createWorld();
  Object.assign(world.character, { x: 2, y: 2, action: 'rest' });
  world.trees = [];
  const field = ambienceLevels(world);
  world.trees.push({ x: 2, y: 3, growth: 1, vitality: 1 });
  assert.ok(ambienceLevels(world).leaves > field.leaves);
  world.campfire = { x: 4, y: 2, litTick: world.tick };
  const passing = ambienceLevels(world);
  world.character.action = 'warmByFire';
  assert.ok(passing.fire > 0 && ambienceLevels(world).fire > passing.fire);
  assert.equal(ambienceLevels(world, { x: 12, y: 2 }).fire, 0);
  world.campfire = null;
  assert.equal(ambienceLevels(world).fire, 0);
});

test('観察先を切り替えても音量の上限を守り、世界と乱数を進めない', () => {
  const world = createWorld({ terrain: 'waterside' });
  const control = createWorld({ terrain: 'waterside' });
  for (let i = 0; i < 80; i++) {
    const point = { x: i / 2, y: 8.5 };
    const levels = ambienceLevels(world, point, .35);
    assert.ok(Object.values(levels).every(v => v >= 0));
    assert.ok(Math.hypot(...Object.values(levels)) <= .3);
    assert.ok(Object.values(ambienceLevels(world, point, 0)).every(v => v === 0));
    assert.deepEqual(ambienceLevels(world, point, .35), levels);
    stepWorld(world);
    stepWorld(control);
  }
  assert.deepEqual(world, control);
});
