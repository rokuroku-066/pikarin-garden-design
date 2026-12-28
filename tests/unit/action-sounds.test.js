import test from 'node:test';
import assert from 'node:assert/strict';
import { createActionSounds } from '../../src/audio/actions.js';
import { TICK_MS } from '../../src/core/config.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';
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
    Object.assign(tileAt(world, ++c.x, c.y), { shallow: 0, puddle: 0, leafCover: 0, wear: 0 }, tile);
    const sound = sample(world);
    assert.equal(sample(world), undefined);
    return sound;
  };
  assert.equal(new Set(Array.from({ length: 4 }, () => walk().offset)).size, 4);
  assert.equal(walk().kind, 'grass');
  assert.equal(walk({ wear: .5 }).kind, 'path');
  assert.equal(walk({ puddle: .2 }).kind, 'splash');
  assert.equal(walk({ leafCover: .4 }).kind, 'bedding');
  world.seasons.snow = .8;
  assert.equal(walk({ shallow: .3 }).kind, 'splash');
  assert.equal(walk({ puddle: .2 }).kind, 'snow');
  world.nests.push({ x: c.x + 1, y: c.y, leaves: .4 });
  const bed = walk();
  assert.ok(bed.kind === 'bedding' && bed.gain < 1);
  c.action = 'eat';
  assert.equal(walk().kind, 'snow');
  world.tick++;
  assert.equal(sample(world), undefined);
  world.tick += 6;
  c.x += 2;
  assert.equal(sample(world), undefined);
});

test('同じtickの途中の着地、曲がり角、最後の一歩は描いた足元で一度だけ鳴る', () => {
  const world = createWorld();
  const c = world.character;
  const motion = createCharacterMotion(), sample = createActionSounds();
  Object.assign(c, { x: 3, y: 2, action: 'walk', moveCooldown: 2 });
  Object.assign(tileAt(world, 2, 2), { puddle: .3 });
  Object.assign(tileAt(world, 2, 1), { puddle: 0, shallow: 0, wear: .5 });
  function frame(ms) {
    const pose = motion.sample(world, ms);
    const cue = sample(world, pose);
    assert.equal(sample(world, pose), undefined);
    return cue?.kind;
  }
  frame(0);
  c.x--;
  world.tick++;
  assert.equal(frame(250), undefined);
  world.tick++;
  assert.equal(frame(624), undefined);
  assert.equal(frame(625), 'splash');
  world.tick++;
  assert.equal(frame(750), undefined);
  // 次のマスに進んだ瞬間は、まだ水たまりの上。
  c.y--;
  world.tick++;
  assert.equal(frame(1000), 'splash');
  world.tick++;
  assert.equal(frame(1250), undefined);
  world.config.speed = .5;
  assert.equal(frame(1499), undefined);
  assert.equal(frame(1500), 'path');
  world.config.speed = 2;
  world.tick++;
  assert.equal(frame(1687), undefined);
  world.tick++;
  assert.equal(frame(1688), 'path');
  assert.equal(frame(1910), undefined);
});

test('回り道を歩き切るときは、残りの足運びにも着地音が合う', () => {
  const world = createWorld();
  const { x, y } = world.character;
  const sample = createActionSounds();
  const frame = extraWalk => sample(world, { x, y, moving: true, extraWalk });
  frame(0);
  assert.equal(frame(.49), undefined);
  assert.ok(frame(.5)?.kind);
  assert.equal(frame(.5), undefined);
  assert.ok(frame(1)?.kind);
  assert.equal(sample(world), undefined);
});

test('観察を歩幅の途中で再開しても過去の接地を鳴らさず、遅れたコマは一音にまとめる', () => {
  const world = createWorld();
  const c = world.character;
  const sample = createActionSounds();
  const moving = x => sample(world, { x, y: c.y, moving: true });
  sample(world);
  c.x++;
  world.tick++;
  assert.equal(moving(c.x - 1), undefined);
  sample(null);
  assert.ok(moving(c.x - .3).stop);
  assert.equal(moving(c.x - .1), undefined);
  assert.ok(sample(world).kind);
  c.x++;
  world.tick++;
  moving(c.x - 1);
  world.tick += 3;
  assert.ok(sample(world).kind);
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
  assert.equal(at('build', 8, { carrying: 'leaf' }), undefined);
  assert.equal(at('build', 23), 'bedding');
  assert.equal(at('build', 23, { carrying: 'twig' }), 'twig');
  assert.equal(at('build', 23, { carrying: 'fruit' }), undefined);
  assert.equal(at('lightFire', 10, { carrying: 'twig', fireTarget: null }), undefined);
  assert.equal(at('lightFire', 10, { fireTarget: { x: c.x + 2, y: c.y } }), 'twig');
  assert.equal(at('nestWork', 12, { carrying: null, nestTask: 'frame' }), 'twig');
  assert.equal(at('nestWork', 12, { nestTask: 'pillow' }), 'bedding');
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

test('姿勢がまだ歩行中なら採取の音を待ち、通り過ぎた動作は後追いしない', () => {
  const world = createWorld();
  const c = world.character, sample = createActionSounds();
  Object.assign(c, { action: 'gather', target: { x: c.x, y: c.y }, actionTicks: 5, materialKind: 'leaf' });
  const pose = { x: c.x, y: c.y, moving: true };
  sample(world, pose);
  world.tick++;
  c.actionTicks++;
  assert.equal(sample(world, pose), undefined);
  assert.equal(sample(world), undefined);
  world.tick++;
  c.actionTicks++;
  assert.equal(sample(world), undefined);
});

test('眠った子が枕に手を置いたときだけ、小さな葉の音を一回または二回鳴らす', () => {
  const world = createWorld(), c = world.character;
  const { x, y } = world.nest;
  Object.assign(c, { x, y, action: 'sleep', target: { x, y } });
  function taps(double, pillow) {
    const sample = createActionSounds(), hits = [];
    world.nest.furnishings.pillow = pillow;
    world.personality.gesture = { kind: 'pillow', tick: world.tick, double };
    for (let i = 0; i < 8; i++, world.tick++) {
      const cue = sample(world);
      if (cue?.kind) {
        assert.ok(cue.kind === 'bedding' && cue.gain > 0 && cue.gain < .5);
        hits.push(i);
      }
    }
    return hits;
  }
  assert.deepEqual(taps(false, .1), [4]);
  assert.deepEqual(taps(true, .1), [2, 6]);
  assert.deepEqual(taps(false, 0), []);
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
  assert.equal(sample(world), undefined);
  Object.assign(world.social.task, { previous: { x: c.x, y: c.y }, target: { x: c.x, y: c.y + 1 } });
  c.lastDecisionTick = ++world.tick;
  assert.equal(sample(world).kind, 'glow');
  world.tick++;
  assert.equal(sample(world), undefined);
});

test('行動音を繰り返し判定しても同じたねの庭と世界・乱数・保存対象が一致する', () => {
  const world = createWorld(), control = createWorld();
  const sample = createActionSounds();
  const kinds = new Set();
  const motion = createCharacterMotion(), steps = [];
  for (let i = 0; i < 220; i++) {
    for (let part = 0; part < 4; part++) {
      const time = i + part / 4;
      const pose = motion.sample(world, time * TICK_MS);
      const sound = sample(world, pose);
      if (sound?.kind) {
        kinds.add(sound.kind);
        if (i < 20) steps.push(time);
      }
      assert.equal(sample(world, pose), undefined);
    }
    stepWorld(world);
  }
  stepWorld(control, 220);
  assert.deepEqual(steps, [3.5, 5, 6.5, 8, 9.5, 11, 12.5, 14, 15.5, 17]);
  assert.ok(kinds.has('grass') && kinds.has('leaf') && kinds.has('bedding'));
  assert.deepEqual(world, control);
});
