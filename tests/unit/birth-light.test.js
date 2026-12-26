import test from 'node:test';
import assert from 'node:assert/strict';
import { leafUmbrellas } from '../../src/rendering/outings.js';

test('雨の中を歩き出した子の葉の傘は、親の見守りが終わってから開く', () => {
  const child = { actor: { id: 3, character: { path: [] } }, figure: { pose: { moving: true } }, size: .91, x: 5, z: 5 };
  const world = { tick: 4805, config: { season: 'spring' }, weather: 'rain', population: { birth: { childId: child.actor.id } } };
  assert.equal(leafUmbrellas(world, [child]).size, 0);
  delete world.population.birth;
  assert.ok(leafUmbrellas(world, [child]).has(child.actor.id));
});
