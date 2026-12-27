import test from 'node:test';
import assert from 'node:assert/strict';
import { createActionSounds } from '../../src/audio/actions.js';
import { actorView } from '../../src/simulation/actors.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { arriveToShareLight, flowerLightGarden } from '../support/flower-light-fixtures.js';
import { storyGarden } from '../support/story-garden.js';

test('足音は到着したマスで変わり、待機・再描画・離れた地点への切り替えでは鳴らない', () => {
  const world = createWorld();
  const c = world.character;
  const sample = createActionSounds();
  Object.assign(c, { x: 0, y: 0, action: 'walk' });
  sample(world);
  const walk = (tile = {}) => {
    world.tick += 3;
    Object.assign(tileAt(world, ++c.x, c.y), { shallow: 0, puddle: 0, leafCover: 0 }, tile);
    const sound = sample(world);
    assert.equal(sample(world), undefined);
    return sound;
  };
  assert.equal(new Set(Array.from({ length: 4 }, () => walk().offset)).size, 4);
  assert.equal(walk().kind, 'grass');
  assert.equal(walk({ puddle: .2 }).kind, 'splash');
  assert.equal(walk({ leafCover: .4 }).kind, 'bedding');
  world.seasons.snow = .8;
  assert.equal(walk({ shallow: .3 }).kind, 'splash');
  c.action = 'eat';
  assert.equal(walk().kind, 'snow');
  world.tick++;
  assert.equal(sample(world), undefined);
  world.tick += 6;
  c.x += 2;
  assert.equal(sample(world), undefined);
});

test('採取と寝床の作業では材料、食事では手元の実としぐさを確かめる', () => {
  const world = createWorld();
  const c = world.character;
  function at(action, beat, fields) {
    const sample = createActionSounds();
    Object.assign(c, { action, target: { x: c.x, y: c.y }, path: [], actionTicks: beat - 1 }, fields);
    sample(world);
    c.actionTicks++;
    world.tick++;
    return sample(world)?.kind;
  }
  assert.equal(at('gather', 6, { materialKind: 'leaf' }), 'leaf');
  assert.equal(at('gather', 6, { materialKind: 'twig' }), 'twig');
  assert.equal(at('gather', 6, { path: [{ x: 1, y: 1 }] }), undefined);
  assert.equal(at('build', 8, { carrying: 'leaf' }), 'bedding');
  assert.equal(at('build', 18, { carrying: 'twig' }), 'twig');
  assert.equal(at('build', 8, { carrying: 'fruit' }), undefined);
  assert.equal(at('lightFire', 6, { carrying: 'twig' }), 'twig');
  assert.equal(at('nestWork', 8, { carrying: null, nestTask: 'frame' }), 'twig');
  assert.equal(at('nestWork', 8, { nestTask: 'pillow' }), 'bedding');
  world.trees = [{ x: c.x, y: c.y, fruit: 1 }];
  assert.equal(at('forage', 6), 'pluck');
  assert.equal(at('stockForage', 6), 'pluck');
  world.trees = [];
  assert.equal(at('forage', 6), undefined);
  assert.equal(at('eat', 6), undefined);
  world.personality.gesture = { kind: 'fruit' };
  assert.equal(at('eat', 6, { carrying: 'fruit' }), undefined);
  world.personality.gesture = null;
  assert.equal(at('eat', 13), 'bite');
});

test('倍速で斧の打撃をまたいでも一音だけ鳴らし、中断後は鳴らさない', () => {
  const world = createWorld({ speed: 2 });
  const sample = createActionSounds();
  const c = world.character;
  Object.assign(c, { action: 'chop', target: { x: c.x, y: c.y }, cutTarget: world.trees[0], actionTicks: 0 });
  sample(world);
  const advance = ticks => {
    c.actionTicks += ticks;
    world.tick += ticks;
    return sample(world);
  };
  assert.equal(advance(5), undefined);
  const first = advance(2);
  assert.equal(first.kind, 'chop');
  assert.equal(advance(1), undefined);
  assert.notEqual(advance(11).offset, first.offset);
  c.cutTarget = null;
  assert.equal(advance(11), undefined);
  c.target = null;
  assert.equal(advance(12), undefined);
});

test('観察の開始・再開や別の子への切り替えで鳴らし直さず、光分けの中断も反映する', () => {
  const sample = createActionSounds();
  const { world, child } = storyGarden();
  const other = actorView(world, child);
  sample(world);
  world.tick++;
  child.character.x++;
  assert.ok(sample(other).stop);
  assert.ok(sample(null).stop);
  world.tick++;
  assert.ok(sample(world).stop);
  const garden = arriveToShareLight(flowerLightGarden());
  sample(garden);
  stepWorld(garden, 8);
  assert.equal(sample(garden).kind, 'glow');
  sample(null);
  assert.ok(sample(garden).stop);
  stepWorld(garden, 16);
  garden.flowers = [];
  assert.equal(sample(garden), undefined);
});

test('雨宿り中の身震いと光の玉が転がる瞬間にだけ鳴らす', () => {
  const world = createWorld();
  const c = world.character;
  const sample = createActionSounds();
  world.weather = 'rain';
  world.tick = 90;
  Object.assign(c, { action: 'shelter', intent: 'shelter', target: { x: c.x, y: c.y }, wetness: .4, actionTicks: 63 });
  sample(world);
  world.tick++;
  c.actionTicks++;
  assert.equal(sample(world).kind, 'shake');
  world.tick++;
  c.actionTicks++;
  assert.equal(sample(world), undefined);
  world.social.task = { kind: 'play' };
  Object.assign(c, { action: 'walk', intent: 'social', lastDecisionTick: ++world.tick });
  assert.equal(sample(world).kind, 'glow');
  world.tick++;
  assert.equal(sample(world), undefined);
});

test('行動音を繰り返し判定しても同じたねの庭と世界・乱数・保存対象が一致する', () => {
  const world = createWorld(), control = createWorld();
  const sample = createActionSounds();
  const kinds = new Set();
  for (let i = 0; i < 220; i++) {
    const sound = sample(world);
    if (sound?.kind) kinds.add(sound.kind);
    assert.equal(sample(world), undefined);
    stepWorld(world);
  }
  stepWorld(control, 220);
  assert.ok(kinds.has('grass') && kinds.has('leaf') && kinds.has('bedding'));
  assert.deepEqual(world, control);
});
