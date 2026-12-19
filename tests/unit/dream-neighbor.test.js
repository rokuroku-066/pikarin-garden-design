import test from 'node:test';
import assert from 'node:assert/strict';
import { dreamNeighbor } from '../../src/character/dreams.js';
import { actorView, bindPrimary } from '../../src/simulation/actors.js';
import { describeAction } from '../../src/ui/narrative.js';
import { createObservationUI } from '../../src/ui/observation.js';

function sleeper(id, x, y, actionTicks = 20) {
  return { id, groupId: 1, character: { x, y, action: 'sleep', intent: 'sleep', actionTicks },
    personality: { dream: 'flower' }, social: {} };
}

function garden(...characters) {
  return bindPrimary({ tick: 100, config: { season: 'spring' }, weather: 'sunny', characters,
    groups: [{ id: 1, nestId: 1 }, { id: 2, nestId: 2 }],
    nests: [{ id: 1, x: 5, y: 5 }, { id: 2, x: 8, y: 5 }] });
}

test('同じ寝床の中で距離、寝ついた時刻の差、個体番号の順に選び、起きるたびに選び直す', () => {
  const me = sleeper(1, 4, 5), closest = sleeper(5, 5, 5, 70);
  const early = sleeper(4, 5, 4, 23), late = sleeper(3, 5, 6, 17), far = sleeper(2, 6, 5, 13);
  const world = garden(me, early, far, late, closest);
  for (const neighbor of [closest, late, early, far]) {
    assert.equal(dreamNeighbor(world), neighbor);
    neighbor.character.action = 'explore';
  }
  assert.equal(dreamNeighbor(world), null);
});

test('ふたりとも夢が始まった時だけ、現在の所属と寝床の中心か上下左右を照合する', () => {
  const a = sleeper(1, 5, 5, 12), b = sleeper(2, 6, 5, 12);
  const world = garden(a, b), view = actorView(world, b);
  assert.equal(dreamNeighbor(view), a);
  for (const actor of [a, b]) {
    actor.character.actionTicks = 11;
    assert.equal(dreamNeighbor(view), null);
    actor.character.actionTicks = 12;
    actor.personality.dream = null;
    assert.equal(dreamNeighbor(view), null);
    actor.personality.dream = 'play';
    actor.groupId = 2;
    assert.equal(dreamNeighbor(view), null);
    actor.groupId = 1;
  }
  b.character.y = 6;
  assert.equal(dreamNeighbor(world), null);
  assert.equal(dreamNeighbor(view), null);
  b.character.y = 5;
  assert.equal(dreamNeighbor(view), a);
  world.nests[0].x = 4;
  assert.equal(dreamNeighbor(view), null);
  a.groupId = b.groupId = 2;
  a.character.x = 7;
  b.character.x = 9;
  assert.equal(dreamNeighbor(view), a);
});

test('見守る子の花色から順に伝え、同じ色でも同じ株とは断定しない', () => {
  const a = sleeper(1, 5, 5), b = sleeper(2, 6, 5);
  const world = garden(a, b);
  a.personality.flowerDreamColor = '#FF9588';
  b.personality.flowerDreamColor = '#9ddfff';
  const before = structuredClone(world);
  assert.equal(describeAction(world), 'さんご色のお花の夢。2号は空色のお花の夢');
  const elements = { garden: { setAttribute(name, value) { this[name] = value; } } };
  const ui = createObservationUI({ body: { dataset: {} }, getElementById: id => elements[id] ??= {} });
  ui.update(actorView(world, b), true);
  assert.equal(elements['current-action'].textContent, 'ぴかりん2号　空色のお花の夢。1号はさんご色のお花の夢');
  assert.match(elements.garden['aria-label'], /ぴかりん2号は空色のお花の夢。1号はさんご色のお花の夢/);
  assert.deepEqual(world, before);
  b.personality.flowerDreamColor = '#ff9588';
  assert.equal(describeAction(world), '2号と、ふたりともさんご色のお花の夢');
  delete a.personality.flowerDreamColor;
  a.personality.flowerVisits = [{ id: 9, color: '#ffb6d8' }];
  assert.equal(describeAction(world), 'お花の夢。2号はさんご色のお花の夢');
  b.personality.flowerDreamColor = '#112233';
  assert.equal(describeAction(world), '2号と、ふたりともお花の夢');
});

test('夢の題材と番号を区別し、なでた時や移動中は従来の字幕を優先する', () => {
  const a = sleeper(1, 5, 5), b = sleeper(2, 5, 5);
  const world = garden(a, b);
  a.personality.dream = 'butterfly';
  b.personality.dream = 'fruit';
  assert.equal(describeAction(world), '蝶に乗る夢。2号は木の実をひとりじめする夢');
  b.personality.dream = 'play';
  assert.equal(describeAction(world), '蝶に乗る夢。2号は光の玉と遊ぶ夢');
  a.social.response = { kind: 'pet' };
  assert.equal(describeAction(world), '小さく寝息をたてています');
  delete a.social.response;
  assert.equal(describeAction(world, { moving: true }), '寝床へ帰っています');
  b.character.action = 'explore';
  assert.equal(describeAction(world), '大きな蝶に乗って空を飛ぶ夢を見ています');
});
