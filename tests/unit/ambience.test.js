import test from 'node:test';
import assert from 'node:assert/strict';
import { ambienceLevels } from '../../src/audio/ambience.js';
import { actorView } from '../../src/simulation/actors.js';
import { CAMPFIRE_TICKS } from '../../src/simulation/campfire.js';
import { CREEK_DEPTH } from '../../src/simulation/landscape.js';
import { TREE_FORMS } from '../../src/simulation/vegetation.js';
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

test('小川の音は水のある間だけ鳴り、最後の一歩も表示位置からの距離を使う', () => {
  const world = createWorld();
  Object.assign(world.character, { x: 1, y: 0, action: 'rest' });
  const tile = world.tiles[0];
  tile.puddle = .25;
  assert.equal(ambienceLevels(world).water, 0, '水たまりだけでは流れない');
  world.landscape.channels[0] = CREEK_DEPTH;
  const step = { x: 1.5, y: 0, moving: true };
  const walking = () => ambienceLevels(world, null, 1, step);
  const creek = ambienceLevels(world).water;
  assert.ok(walking().water > 0 && walking().water < creek);
  world.character.action = 'sleep';
  assert.ok(walking().water > ambienceLevels(world).water);
  const pond = { x: 0, y: 0 };
  assert.deepEqual(ambienceLevels(world, pond, 1, step), ambienceLevels(world, pond));
  tile.puddle = .05;
  assert.equal(walking().water, 0);
  tile.terrain = 'water';
  assert.ok(walking().water > creek);
  world.weather = 'rain';
  world.character.action = 'shelter';
  assert.ok(walking().rain > ambienceLevels(world).rain);
});

test('葉擦れは近くの木の葉の茂り方に合わせ、冬もイチイの葉は残る', () => {
  const world = createWorld({ season: 'summer' });
  world.tick = 500;
  Object.assign(world.character, { x: 2, y: 2, action: 'rest' });
  world.trees = [];
  const field = ambienceLevels(world);
  const tree = { x: 2, y: 3, growth: 1, vitality: 1, heritage: { family: TREE_FORMS.indexOf('apple') } };
  world.trees.push(tree);
  const summer = ambienceLevels(world).leaves;
  assert.ok(summer > field.leaves);
  world.config.season = 'winter';
  const winter = ambienceLevels(world).leaves;
  assert.ok(winter < summer);
  tree.heritage.family = TREE_FORMS.indexOf('yew');
  assert.ok(ambienceLevels(world).leaves > winter);
});

test('焚火の音は炎の勢いと一緒に変わり、座ってから強くなる', () => {
  const world = createWorld();
  Object.assign(world.character, { x: 2, y: 2, action: 'rest' });
  world.tick = 1200;
  world.campfire = { x: 4, y: 2, litTick: world.tick };
  const passing = ambienceLevels(world);
  world.character.action = 'warmByFire';
  const moving = { x: 2, y: 2, moving: true };
  assert.equal(ambienceLevels(world, null, 1, moving).fire, passing.fire);
  const start = ambienceLevels(world).fire;
  assert.ok(passing.fire > 0 && start > passing.fire);
  const still = () => ambienceLevels(world, null, 1, null, true).fire;
  const steady = still();
  // 風や日照によるミックスの変化を避け、点火からの経過だけを変える。
  world.campfire.litTick = world.tick - CAMPFIRE_TICKS / 2;
  const burning = ambienceLevels(world).fire;
  assert.ok(burning > start);
  assert.equal(still(), steady);
  world.campfire.litTick = world.tick - CAMPFIRE_TICKS + 1;
  assert.ok(ambienceLevels(world).fire < burning);
  assert.equal(still(), steady);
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
