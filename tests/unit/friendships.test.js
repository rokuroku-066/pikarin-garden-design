import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreWorld } from '../../src/persistence/storage.js';
import { friendsOf, minutesTogether } from '../../src/records/friendships.js';
import { updateFriends } from '../../src/simulation/friends.js';
import { watchGarland } from '../../src/ui/garland.js';
import { storyPicture } from '../../src/ui/story-picture.js';
import { storyGarden } from '../support/story-garden.js';

test('ふたりの記録は同じ群れで起きている間に増え、両方からの仲良しと片方だけを区別する', () => {
  const { world, first, child } = storyGarden();
  const list = actor => friendsOf(world, actor);
  assert.deepEqual(list(first), []);
  for (let i = 0; i < 40; i++) {
    world.tick++;
    updateFriends(world);
  }
  assert.equal(list(first)[0].times, 2);
  assert.ok(!list(first)[0].chosen);
  world.tick += 20;
  updateFriends(world);
  const before = structuredClone(world);
  const [friend, other] = list(first);
  assert.equal(minutesTogether(friend.times), 36);
  assert.equal(friend.actor.id, 2);
  assert.ok(friend.mutual);
  assert.equal(other.actor.id, child.id);
  assert.ok(!other.chosen && other.chooses);
  assert.ok(list(child)[0].chosen && !list(child)[0].chooses);
  assert.deepEqual(world, before);
  const saved = restoreWorld(JSON.parse(JSON.stringify(world)));
  assert.equal(saved.error, null);
  assert.deepEqual(friendsOf(saved.world, saved.world.characters[0]), list(first));

  world.characters[1].character.action = 'sleep';
  world.tick += 20;
  updateFriends(world);
  assert.ok(list(first)[0].mutual);
  assert.equal(list(first)[0].actor, child);
  assert.equal(list(first)[1].times, 3);
  assert.equal(minutesTogether(15), 180);
});

test('別の群れになった相手と再び同じ群れになった相手。光に還った子や旧版の記録は加えない', () => {
  const { world, first, child } = storyGarden();
  world.friends.links.push({ a: 1, b: 2, times: 6, seen: 57600 }, { a: 1, b: 3, times: 6, seen: 57580 });
  const list = () => friendsOf(world, first);
  assert.equal(list()[0].actor.id, 2);
  world.characters[1].groupId = 2;
  assert.equal(list()[0].actor, child);
  assert.ok(!list()[1].together && !list()[1].chooses);
  world.characters[1].groupId = 1;
  assert.ok(list()[0].mutual);
  world.characters.pop();
  assert.equal(list().length, 1);
  world.simulationVersion = 56;
  delete world.friends;
  assert.deepEqual(list(), []);
});

test('花が増えた直後の一組を自動観察に添え、カメラと字幕、世界を保つ', () => {
  const { world, first } = storyGarden();
  first.character.action = 'explore';
  world.friends.links.push({ a: 1, b: 2, times: 15, seen: world.tick },
    { a: 1, b: 3, times: 30, seen: world.tick });
  const camera = { actorId: 1, tour: {} };
  const see = (overrides = {}) => {
    const before = structuredClone(world);
    const shot = { key: first.id, score: 2, ...overrides };
    watchGarland(world, camera.tour, shot);
    camera.tour.shot = shot;
    assert.equal(shot.caption, overrides.caption);
    assert.equal(camera.actorId, 1);
    assert.deepEqual(world, before);
    return storyPicture(world, camera);
  };
  assert.equal(see({ caption: '別の見どころ' }), undefined);
  world.tick += 4;
  assert.match(see().label, /1号と3号.*2輪目/);
  world.tick += 15;
  assert.match(see().label, /2輪目/);
  world.tick++;
  assert.equal(see(), undefined);
  world.friends.links[0].seen = world.tick;
  assert.equal(see(), undefined);
  world.tick += 580;
  world.friends.links[0].seen = world.tick;
  assert.equal(see(), undefined);
  world.tick += 4;
  assert.match(see().label, /1号と2号.*1輪目/);
  world.tick += 616;
  world.friends.links[0].seen = world.tick;
  world.friends.links[0].times = 240;
  assert.equal(see(), undefined);
});
