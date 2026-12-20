import test from 'node:test';
import assert from 'node:assert/strict';
import { flowerVisitors, relation } from '../../src/records/kin.js';

test('同じ一輪は株番号・場所・色で照合し、今いる子と光に還った子を訪問順に並べる', () => {
  const flower = { id: 0, x: 2, y: 5, color: '#9ddfff', firstTick: 100 };
  const resident = (id, ...flowerVisits) => ({ id, personality: { flowerVisits } });
  const world = {
    characters: [
      resident(5, flower),
      resident(6, { ...flower, firstTick: 70 }, { ...flower, id: 2, firstTick: 140 }),
      resident(7, { ...flower, id: 1 }),
      { ...resident(8), seedBloom: { flowerId: flower.id } },
    ],
    population: { history: [
      { id: 1, favoriteFlower: { ...flower, x: 3 } },
      { id: 2, favoriteFlower: flower },
      { id: 3, favoriteFlower: { ...flower, color: '#9DDFFF', firstTick: 70 } },
      { id: 4, favoriteFlower: { ...flower, color: '#ff9588' } },
    ] },
  };
  const before = structuredClone(world);
  assert.deepEqual(flowerVisitors(world, 5, flower).map(entry => entry.actor.id), [3, 6, 2]);
  assert.deepEqual(flowerVisitors(world, 2, flower).map(entry => entry.actor.id), [3, 6, 5]);
  assert.deepEqual(flowerVisitors(world, 7, { ...flower, id: 1 }), []);
  assert.deepEqual(world, before);
});

test('仲間の続柄は互いにきょうだいでも親子を先に伝える', () => {
  const parent = { id: 3, parents: [1, 2] };
  const child = { id: 4, parents: [3, 1] };
  assert.equal(relation(child, parent), '親');
  assert.equal(relation(parent, child), '子');
  assert.equal(relation(child, { id: 5, parents: [3, 2] }), 'きょうだい');
  assert.equal(relation(parent, parent), '');
  assert.equal(relation(child, { id: 2, parents: [] }), '');
});
