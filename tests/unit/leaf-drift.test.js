import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLeafDrift, planLeafDrift, leafDriftDirection } from '../../src/simulation/leaf-drift.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { leafDriftGarden } from '../support/leaf-drift-fixtures.js';

const directions = [
  { name: 'east', dx: 1, dy: 0 }, { name: 'west', dx: -1, dy: 0 },
  { name: 'north', dx: 0, dy: -1 }, { name: 'south', dx: 0, dy: 1 },
];
function grid(width = 3, height = 3, direction = 0) {
  return { simulationVersion: 34, width, height, config: { seed: `independent-leaf-qa-${direction}` },
    weather: 'sunny', tick: 379, rngState: 12345, extra: { retained: true },
    tiles: Array.from({ length: width * height }, () => ({ terrain: 'land', litter: 0,
      moisture: .2, puddle: 0, grass: 0, shade: 0, fertility: .5, twigs: .4 })) };
}
const leafTotal = world => world.tiles.reduce((sum, tile) => sum + tile.litter, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} / ${b}`);

test('四方向とも既存葉だけを一段移し、地図外の流出だけが在庫差になる（CHECK-78）', () => {
  directions.forEach((direction, index) => {
    const world = grid(3, 3, index), before = structuredClone(world);
    assert.deepEqual(leafDriftDirection(world.config.seed), { index, ...direction });
    const from = 4, to = (1 + direction.dy) * 3 + 1 + direction.dx;
    world.tiles[from].litter = .5; world.tiles[to].litter = .25;
    before.tiles = structuredClone(world.tiles);
    const plan = applyLeafDrift(world);
    near(plan.internalTotal, .002); near(plan.exportedTotal, .001);
    near(world.tiles[from].litter, .498); near(world.tiles[to].litter, .251);
    near(leafTotal(before) - leafTotal(world), plan.exportedTotal);
    assert.ok(world.tiles.every(tile => tile.litter >= 0 && tile.litter <= 1));
    const otherFields = structuredClone(world);
    otherFields.tiles.forEach((tile, i) => { tile.litter = before.tiles[i].litter; });
    assert.deepEqual(otherFields, before);
  });
});

test('満杯先が同更新で外へ流出しても、その予定空きを先取りしない（CHECK-78）', () => {
  const world = grid(2, 1); world.tiles[0].litter = .5; world.tiles[1].litter = 1;
  const plan = applyLeafDrift(world);
  near(world.tiles[0].litter, .5); near(world.tiles[1].litter, .996);
  assert.equal(plan.internalTotal, 0); near(plan.exportedTotal, .004);
  applyLeafDrift(world); assert.ok(world.tiles[0].litter < .5);
});

test('着いた葉は同じ更新でさらに隣や地図外へ移らない（CHECK-78）', () => {
  const world = grid(2, 1); world.tiles[0].litter = 1;
  const first = applyLeafDrift(world);
  near(world.tiles[1].litter, .004); assert.equal(first.exportedTotal, 0);
  const second = applyLeafDrift(world); assert.ok(second.exportedTotal > 0);
});

test('水には移さず、右端を次の行へつなげず、雨や湿潤では止まる（CHECK-78）', () => {
  const water = grid(2, 1); water.tiles[0].litter = .7; water.tiles[1].terrain = 'water';
  assert.equal(applyLeafDrift(water).total, 0); near(water.tiles[0].litter, .7);
  const edge = grid(2, 2); edge.tiles[1].litter = .7;
  assert.ok(applyLeafDrift(edge).exportedTotal > 0); assert.equal(edge.tiles[2].litter, 0);
  for (const patch of [{ moisture: .7 }, { puddle: .15 }, { moisture: 1 }]) {
    const world = grid(2, 1); Object.assign(world.tiles[0], { litter: 1 }, patch);
    assert.equal(applyLeafDrift(world).total, 0);
  }
  const rain = grid(2, 1); rain.weather = 'rain'; rain.tiles[0].litter = 1;
  assert.equal(applyLeafDrift(rain).total, 0);
});

test('草と木陰は移送を弱め、計画/再描画相当の参照は状態や乱数を変えない（CHECK-78）', () => {
  const clear = grid(2, 1); clear.tiles[0].litter = 1;
  const grassy = structuredClone(clear), shaded = structuredClone(clear);
  grassy.tiles[0].grass = 1; shaded.tiles[0].shade = 1;
  const before = structuredClone(clear), planned = planLeafDrift(clear);
  assert.deepEqual(planLeafDrift(clear), planned); assert.deepEqual(clear, before);
  assert.ok(planLeafDrift(grassy).total > 0 && planLeafDrift(grassy).total < planned.total);
  assert.ok(planLeafDrift(shaded).total > 0 && planLeafDrift(shaded).total < planned.total);
  const copy = structuredClone(clear); applyLeafDrift(clear); applyLeafDrift(copy);
  assert.deepEqual(clear, copy); assert.equal(clear.rngState, before.rngState);
});

test('環境更新は旧33へ移送を後付けせず、34以降だけ既存葉を動かす（CHECK-78）', () => {
  const legacy = leafDriftGarden({ version: 33 }), current = leafDriftGarden({ version: 38 });
  updateEnvironment(legacy); updateEnvironment(current);
  const source = 4 * current.width + 8, destination = source + 1;
  assert.equal(legacy.tiles[destination].litter, 0);
  assert.ok(current.tiles[destination].litter > 0);
  assert.ok(current.tiles[source].litter < legacy.tiles[source].litter);
  const boundary = 4 * current.width + current.width - 1;
  assert.ok(current.tiles[boundary].litter < legacy.tiles[boundary].litter);
  assert.equal(current.rngState, legacy.rngState);
});
