import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { actorView } from '../../src/simulation/actors.js';
import { LOOK_AROUND_TICKS } from '../../src/core/config.js';
import { greetings } from '../../src/character/greeting.js';
import { describeAction } from '../../src/ui/narrative.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

function together(count = 2) {
  const world = createWorld();
  const first = world.characters[0];
  for (let id = 2; id <= count; id++) world.characters.push({ ...structuredClone(first), id });
  for (const actor of world.characters) {
    const point = { x: actor.id - 1, y: 0 };
    Object.assign(actor.character, point, { target: point, actionTicks: 4, moveCooldown: 2 });
  }
  return world;
}

test('手を振る相手は両方から同じ。先着、親子、距離で組を決め、ほかの子にも返事をする', () => {
  const world = together(4);
  const [a, b, c, d] = world.characters;
  c.parents = [a.id];
  d.parents = [a.id];
  const pairs = () => Array.from(greetings(world), ([id, wave]) => [id, wave.partnerId]);
  assert.deepEqual(pairs(), [[1, 3], [3, 1], [2, 4], [4, 2]]);
  assert.match(describeAction(actorView(world, c)), /^親の1号と、手を振って/);
  assert.match(describeAction(world), /^子の3号と、手を振って/);
  world.characters.reverse();
  assert.deepEqual(pairs(), [[1, 3], [3, 1], [2, 4], [4, 2]]);
  a.character.actionTicks++;
  b.character.actionTicks++;
  assert.deepEqual(pairs(), [[1, 2], [2, 1], [3, 4], [4, 3]]);
});

test('片手の宝物を残し、社交的な方が先に手を上げる。両幅の地図端でも足元と世界を保つ', () => {
  const world = together();
  const [a, b] = world.characters;
  a.traits.sociality = 0.95;
  b.traits.sociality = 0.05;
  b.treasures.carrying = { kind: 'stone', x: 1, y: 0, tick: 0 };
  assert.ok(greetings(world).get(1).lift > greetings(world).get(2).lift);
  a.character.actionTicks = b.character.actionTicks = LOOK_AROUND_TICKS - 2;
  assert.ok(greetings(world).get(1).lift < greetings(world).get(2).lift);
  const saved = structuredClone(world);
  for (const compact of [false, true]) {
    const one = gardenSceneLayout(world, { compact, actorId: 1 });
    const two = gardenSceneLayout(structuredClone(world), { compact, actorId: 2 });
    for (const f of one.figures) {
      const other = two.figures.find(g => g.id === f.id);
      assert.deepEqual(f.point, other.point);
      assert.deepEqual(f.wave, other.wave);
      assert.ok(f.bounds.left >= 0 && f.bounds.top >= 0);
      assert.equal(f.wave.right, f.id === 1);
    }
    const poses = new Map([[2, { x: 1, y: 0, moving: true, facing: 'right' }]]);
    assert.ok(!gardenSceneLayout(world, { compact, poses }).figures.some(f => f.wave));
  }
  assert.deepEqual(world, saved);
});

test('休憩が短い、作業中、なでられた時や別の群れでは手を振らない', () => {
  for (const interrupt of [
    a => { a.character.actionTicks = 2; },
    a => { a.character.actionTicks = LOOK_AROUND_TICKS - 1; },
    a => { a.character.action = 'walk'; },
    a => { a.character.carrying = 'twig'; },
    a => { a.treasures.viewing = { kind: 'leaf' }; },
    a => { a.social.response = { kind: 'pet' }; },
    a => { a.personality.gesture = { kind: 'bow' }; },
    a => { a.groupId++; },
    a => { a.character.x = a.character.target.x = 12; },
  ]) {
    const world = together();
    interrupt(world.characters[1]);
    assert.equal(greetings(world).size, 0);
    assert.doesNotMatch(describeAction(world), /手を振って/);
  }
});
