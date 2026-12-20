import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { windAt } from '../../src/simulation/dispersal.js';
import { meadowWind } from '../../src/rendering/meadow-wind.js';

test('四方向の自然の風で同じ波が隣の草へ渡り、種に送るそよ風は使わない', () => {
  const world = createWorld();
  world.trees = [];
  world.bushes = [];
  for (const [i, [dx, dy]] of [[1, 0], [0, -1], [-1, 0], [0, 1]].entries()) {
    world.tick = i * 400;
    world.progress.wind = (i + 1) % 4;
    const wind = windAt(world);
    assert.deepEqual([wind.dx, wind.dy], [dx, dy]);
    const here = meadowWind(world, 1000);
    const next = meadowWind(world, 1000 + 100 / wind.strength);
    assert.deepEqual([here.dx, here.dy], [dx, dy]);
    let peaks = 0;
    for (let j = -10; j <= 10; j++) {
      const x = 15 + j * dx, y = 12 + j * dy;
      const value = here.gust(x, y);
      if (value > 0) peaks++;
      assert.ok(Math.abs(value - next.gust(x + dx, y + dy)) < 1e-12);
    }
    assert.ok(peaks > 0 && peaks < 21);
  }
  assert.equal(meadowWind(world, 0), null);
});

test('木立が風下の草と種に同じ割合で作用し、雨の波は早く届く', () => {
  const world = createWorld();
  const point = { x: 20, y: 13 };
  world.trees = [];
  world.bushes = [];
  const times = Array.from({ length: 20 }, (_, i) => 500 * (i + 1));
  const time = times.find(t => meadowWind(world, t).gust(point.x, point.y) > .1);
  const speed = windAt(world, point).strength;
  const open = meadowWind(world, time).gust(point.x, point.y);
  assert.ok(open > 0);
  world.trees = [{ x: point.x - 1, y: point.y, vitality: 1, growth: 1 }];
  const sheltered = meadowWind(world, time).gust(point.x, point.y);
  assert.ok(sheltered > 0 && sheltered < open);
  assert.ok(Math.abs(sheltered / open - windAt(world, point).strength / speed) < 1e-12);
  world.trees[0].vitality = 0;
  assert.equal(meadowWind(world, time).gust(point.x, point.y), open);
  world.weather = 'rain';
  const ratio = windAt(world, point).strength / speed;
  assert.ok(ratio > 1);
  assert.ok(Math.abs(meadowWind(world, time / ratio).gust(point.x, point.y) / ratio - open) < 1e-12);
});
