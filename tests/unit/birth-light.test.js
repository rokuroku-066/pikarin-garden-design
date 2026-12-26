import test from 'node:test';
import assert from 'node:assert/strict';
import { leafUmbrellas } from '../../src/rendering/outings.js';

test('雨の中を歩き出した子の葉の傘は、親の見守りが終わってから開く', () => {
  const child = { id: 3, point: { x: 50, y: 52 }, scale: .55, pose: { moving: true } };
  const world = { tick: 4805, config: { season: 'spring' }, weather: 'rain', population: { birth: { childId: child.id } },
    characters: [{ id: child.id, character: { path: [] } }] };
  assert.equal(leafUmbrellas(world, [child]).size, 0);
  delete world.population.birth;
  assert.ok(leafUmbrellas(world, [child]).has(child.id));
});
