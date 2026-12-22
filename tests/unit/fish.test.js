import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { pondFish, drawFish, FISH_WIDTH, FISH_HEIGHT } from '../../src/rendering/fish.js';
import { drawPondReflections } from '../../src/rendering/pond.js';

const tile = 12, seed = 71;
const school = (world, time = 0) => pondFish(world, tile, seed, time);

function pond() {
  const w = createWorld({ season: 'summer' });
  w.tick = 600;
  // 地図の右下に折り返しに必要な最小の水面を置く。
  for (const [i, cell] of w.tiles.entries()) {
    cell.terrain = i % w.width >= w.width - 4 && Math.floor(i / w.width) >= w.height - 3 ? 'water' : 'land';
  }
  return w;
}

test('群れは両端の地区の小虫と水位に応じて増減し、冷え込むと減り、夜は潜る', () => {
  const w = pond();
  assert.equal(school(w).length, 2);
  for (const patch of w.coevolution.patches) patch.midges = 1;
  assert.equal(school(w).length, 4);
  w.hydrology.level = 1;
  assert.equal(school(w).length, 5);
  w.config.season = 'winter';
  assert.ok(school(w).reduce((sum, fish) => sum + fish.alpha, 0) < 2);
  w.tick = 1800;
  assert.deepEqual(school(w), []);
  w.tick = 600;
  Object.assign(w.tiles.at(-1), { terrain: 'land', shallow: 1 });
  assert.deepEqual(school(w), []);
});

test('岸の住人とシラサギに近い魚は潜り、離れれば同じ位置に戻る', () => {
  const w = pond();
  const before = school(w);
  const light = () => school(w).reduce((sum, fish) => sum + fish.alpha, 0);
  const x = w.width - 5, y = w.height - 2;
  const actor = { character: { x, y } };
  w.characters.push(actor);
  assert.ok(light() < before.length);
  w.characters.pop();
  assert.deepEqual(school(w), before);
  w.coevolution.heron = { x: x + 1, y };
  assert.ok(light() < before.length);
  w.coevolution.heron = null;
  assert.deepEqual(school(w), before);
});

test('地図端で小魚が折り返しても水面の内側に収まり、描画と復元で世界や位置を変えない', () => {
  const w = pond();
  w.hydrology.level = 1;
  for (const p of w.coevolution.patches) p.midges = 1;
  const before = JSON.stringify(w);
  const facing = new Set();
  const left = (w.width - 4) * tile, top = (w.height - 3) * tile;
  const ctx = { globalAlpha: 1, fillRect(x, y, width, height) {
    assert.ok([x, y, width, height].every(Number.isInteger));
    assert.ok(x >= left && x + width <= w.width * tile && y >= top && y + height <= w.height * tile);
  } };
  const scene = { width: w.width, height: w.height, tile };
  for (let t = 0; t < 20000; t += 200) {
    const fish = school(w, t);
    facing.add(fish[0].left);
    for (const [i, f] of fish.entries()) {
      assert.ok(!fish.slice(i + 1).some(g => Math.abs(g.x - f.x) < 7 && Math.abs(g.y - f.y) < 5));
      drawFish({ globalAlpha: 1, fillRect(x, y) {
        assert.ok(x >= f.x && x < f.x + FISH_WIDTH && y >= f.y && y < f.y + FISH_HEIGHT);
      } }, f);
    }
    const bases = drawPondReflections(ctx, w, scene, [], null, t, null, null, seed);
    assert.ok(bases.size > 0);
  }
  assert.equal(facing.size, 2);
  assert.equal(JSON.stringify(w), before);
  assert.deepEqual(school(JSON.parse(before)), school(w));
});
