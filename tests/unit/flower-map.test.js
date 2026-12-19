import test from 'node:test';
import assert from 'node:assert/strict';
import { flowerMap } from '../../src/records/flower-map.js';

const plant = (id, phase, actorId, parents = []) => ({
  id, phase, parents, x: id % 40, y: 29, heritage: { color: '#ffb6d8' },
  journey: actorId ? { actorId, from: { x: 0, y: 0 } } : undefined,
});

function garden() {
  return {
    flowers: [plant(89, 'bud', 2, [58]), plant(4, 'seed'), plant(58, 'bloom', 1, [4, 3]),
      plant(127, 'bloom', 12, [58]), plant(9, 'dormant', 1), plant(3, 'bloom')],
    characters: [{ id: 27, personality: { flowerVisits: [{ id: 58, visits: 2, lastTick: 130 }] } }],
    population: { history: [{ id: 12, favoriteFlower: { id: 58, visits: 4, lastTick: 120 } }, { id: 7 }] },
  };
}

test('花の地図は開花中と旅した種から育った株を一度ずつ並べ、見ている子の一輪を優先する', () => {
  const world = garden();
  const before = structuredClone(world);
  const first = flowerMap(world, null, 12);
  assert.equal(first.selected.id, 127);
  assert.equal(first.blooming, 3);
  assert.equal(first.carried, 4);
  assert.deepEqual(first.order.map(p => p.id), [58, 127, 3, 9, 89]);
  const map = flowerMap(world, 58, 12);
  assert.equal(map.sameCarrier, 2);
  assert.equal(map.parent.id, 3);
  assert.equal(map.child.id, 89);
  assert.deepEqual(map.visitor, { actorId: 12, visits: 4, lastTick: 120 });
  assert.equal(flowerMap(world, 3).visitor, null);
  assert.deepEqual(world, before);
});

test('記憶は株IDで照合し、同じ回数なら新しい訪問を紹介する。入れ替わりで選択を移さない', () => {
  const world = garden();
  world.characters[0].personality.flowerVisits[0].visits = 4;
  assert.equal(flowerMap(world, 58).visitor.actorId, 27);
  const replacement = world.flowers.find(p => p.id === 58);
  replacement.id = 98;
  assert.equal(flowerMap(world, 58).selected, undefined);
  assert.equal(flowerMap(world, 98).visitor, null);
  assert.equal(flowerMap(world, 127).parent, undefined);
  replacement.phase = 'seed';
  assert.equal(flowerMap(world, 98).selected, replacement);
  world.flowers = [plant(4, 'sprout')];
  assert.deepEqual(flowerMap(world).order, []);
});
