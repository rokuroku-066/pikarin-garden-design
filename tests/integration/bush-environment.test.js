import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateEnvironment } from '../../src/simulation/environment.js';

function garden() {
  const world = createWorld({ seed: '茂みと周りの草木' });
  world.tick = 600;
  world.weather = 'sunny';
  world.trees = []; world.seeds = []; world.flowers = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    shade: 0, moisture: 0.6, fertility: 0.7, grass: 0.2, wear: 0, puddle: 0 });
  world.bushes = [{ id: 0, x: 15, y: 10, shape: 1521, kind: 1, growth: 1,
    vitality: 1, reserve: 0.8, phase: 'bud', progress: 0 }];
  world.nextBushId = 1;
  return world;
}

test('茂みの被覆は近くの下草の育ちだけを抑え、木陰や通行可能な地形を変えない', () => {
  const withBush = garden(), withoutBush = structuredClone(withBush);
  withoutBush.bushes = [];
  for (let update = 0; update < 120; update++) {
    updateEnvironment(withBush);
    updateEnvironment(withoutBush);
  }
  const center = 10 * withBush.width + 15;
  assert(withBush.tiles[center].grass < withoutBush.tiles[center].grass);
  assert.equal(withBush.tiles[0].grass, withoutBush.tiles[0].grass);
  assert.deepEqual(withBush.tiles.map(tile => [tile.terrain, tile.shade]),
    withoutBush.tiles.map(tile => [tile.terrain, tile.shade]));
});

test('大きな生きた茂みが木の発芽空間を使い、茂みが消えると既存の種が育てる', () => {
  const world = garden();
  world.seeds = [{ x: 16, y: 10, age: 240 }];
  const control = structuredClone(world);
  control.bushes = [];
  for (let update = 0; update < 120; update++) {
    updateEnvironment(world);
    updateEnvironment(control);
  }
  assert.equal(world.trees.length, 0);
  assert.equal(world.seeds.length, 1);
  assert.equal(control.trees.length, 1);
  world.bushes = [];
  for (let update = 0; update < 120 && world.trees.length === 0; update++) updateEnvironment(world);
  assert.equal(world.trees.length, 1);
  assert.equal(world.seeds.length, 0);
});
