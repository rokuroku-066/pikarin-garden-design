import test from 'node:test';
import assert from 'node:assert/strict';
import { WIDTH, HEIGHT } from '../../src/core/config.js';
import { createWorld } from '../../src/simulation/world.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { tileAt } from '../../src/simulation/spatial.js';

const warm = { temperature: 20, growthFactor: 1 };
const cold = { temperature: 2, growthFactor: 0.2 };
// 仕様の葉量を収支の単位に使い、更新式や落葉処理そのものは複製しない。
const mass = plant => plant.growth * (0.12 + 0.88 * plant.vitality);
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-10, message);
const baseline = .6;
const returned = tile => (tile.fertility - baseline) / .06;
const fallenAt = world => tileAt(world, 11, 11); // fixture の shape=431 は南東を選ぶ。

function nursery() {
  const world = createWorld({ seed: 'bush-litter-balance', season: 'winter' });
  world.trees = []; world.flowers = []; world.seeds = [];
  world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', moisture: 0.34,
    fertility: baseline, shade: 0, wear: 0, puddle: 0, litter: 0, twigs: 0 });
  world.bushes = [{ id: 0, x: 10, y: 10, shape: 431, kind: 0,
    growth: 1, vitality: 1, reserve: 0.65, phase: 'dormant', progress: 0 }];
  world.nextBushId = 1;
  return world;
}

test('固定shapeから南縁を巡回し、水と範囲外を避け、全て不可なら根元へ落とす（CHECK-23）', () => {
  const cases = [
    { label: '西', shape: 0, expected: [9, 11] },
    { label: '中央', shape: 1, expected: [10, 11] },
    { label: '東', shape: 2, expected: [11, 11] },
    { label: 'uint32上限', shape: 0xffffffff, expected: [9, 11] },
    { label: '東から西へ巡回', shape: 2, water: [[11, 11]], expected: [9, 11] },
    { label: '東西が水', shape: 2, water: [[11, 11], [9, 11]], expected: [10, 11] },
    { label: '南側全て水', shape: 2, water: [[9, 11], [10, 11], [11, 11]], expected: [10, 10] },
    { label: '左端', shape: 0, root: [0, 10], expected: [0, 11] },
    { label: '右端', shape: 2, root: [WIDTH - 1, 10], expected: [WIDTH - 2, 11] },
    { label: '下端', shape: 1, root: [10, HEIGHT - 1], expected: [10, HEIGHT - 1] },
  ];
  for (const fixture of cases) {
    const world = nursery(), plant = world.bushes[0];
    const [x, y] = fixture.root ?? [10, 10];
    Object.assign(plant, { x, y, shape: fixture.shape });
    for (const [wx, wy] of fixture.water ?? []) tileAt(world, wx, wy).terrain = 'water';
    const tiles = structuredClone(world.tiles), rng = world.rngState, initial = mass(plant);
    const repeated = structuredClone(world);
    updateBushes(world, 0, cold);
    updateBushes(repeated, 0, cold);
    const [ex, ey] = fixture.expected, index = ey * world.width + ex;
    assert.ok(returned(world.tiles[index]) > 0, fixture.label);
    assert.equal(world.tiles[index].litter, 0, fixture.label);
    near(returned(world.tiles[index]) + mass(plant), initial, fixture.label);
    assert.deepEqual(world.tiles.filter((_, i) => i !== index), tiles.filter((_, i) => i !== index), fixture.label);
    assert.equal(world.rngState, rng);
    assert.deepEqual(world, repeated, fixture.label);
  }
});

test('一定の健康な株と回復中の株は、時間や段階の進行だけで落葉を増やさない（CHECK-23）', () => {
  const stable = nursery(), recovering = nursery();
  tileAt(stable, 10, 10).fertility = 1;
  Object.assign(recovering.bushes[0], { growth: 0.6, vitality: 0.2 });
  const initial = mass(recovering.bushes[0]);
  for (let i = 0; i < 240; i++) {
    for (const world of [stable, recovering]) { world.tick += 20; updateBushes(world, 1, warm); }
  }
  assert.equal(mass(stable.bushes[0]), 1);
  assert.ok(mass(recovering.bushes[0]) > initial);
  for (const world of [stable, recovering]) {
    assert.equal(returned(fallenAt(world)), 0);
    assert.ok(world.tiles.every(tile => tile.litter === 0));
  }
});

test('寒さで実際の葉量が減ると南縁へ落ちるが、根の蓄えと成長履歴は保つ', () => {
  const world = nursery(), plant = world.bushes[0], initial = mass(plant), reserve = plant.reserve;
  for (let i = 0; i < 180; i++) updateBushes(world, 0, cold);
  assert.equal(plant.id, 0);
  assert.equal(plant.growth, 1, '寒さを理由に成長履歴そのものを縮めない');
  assert.ok(plant.reserve >= reserve);
  assert.ok(plant.vitality < 0.5);
  assert.ok(returned(fallenAt(world)) > 0.16, '成熟した株が衰えると南縁の土が肥える');
  near(returned(fallenAt(world)) + mass(plant), initial, '残る葉と落ちた葉の合計を保つ');
  assert.equal(world.stats.bushesWithered, 0);
});

test('乾燥と踏圧で成長・健全さが共に減っても、減った葉量を一度だけ同じ南縁へ返す', () => {
  for (const stress of ['dry', 'wear']) {
    const world = nursery(), plant = world.bushes[0];
    Object.assign(plant, { growth: 0.8, vitality: 0.9 });
    const tile = tileAt(world, 10, 10);
    if (stress === 'dry') tile.moisture = 0;
    else tile.wear = 1;
    const initial = mass(plant), tiles = structuredClone(world.tiles), rng = world.rngState;
    for (let i = 0; i < 120; i++) updateBushes(world, 1, warm);
    assert.ok(plant.growth < 0.8 && plant.vitality < 0.9, stress);
    near(returned(fallenAt(world)) + mass(plant), initial, stress);
    const index = 11 * world.width + 11;
    assert.deepEqual({ ...fallenAt(world), fertility: tiles[index].fertility }, tiles[index], '着地先の肥沃度以外は変えない');
    assert.deepEqual(world.tiles.filter((_, i) => i !== index), tiles.filter((_, i) => i !== index));
    assert.equal(world.rngState, rng, '還元自体では世界乱数を使わない');
  }
});

test('寒さと回復を往復した時は再生分だけが再び落ち、回復中には払い出さない', () => {
  const world = nursery(), plant = world.bushes[0];
  Object.assign(plant, { growth: 0.6, vitality: 0.8 });
  const initial = mass(plant);
  let regenerated = 0;
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let i = 0; i < 90; i++) updateBushes(world, 0, cold);
    const fallen = returned(fallenAt(world)), beforeRecovery = mass(plant);
    assert.ok(fallen > 0);
    for (let i = 0; i < 100; i++) updateBushes(world, 1, warm);
    assert.equal(returned(fallenAt(world)), fallen);
    assert.ok(mass(plant) > beforeRecovery);
    regenerated += mass(plant) - beforeRecovery;
  }
  assert.ok(fallenAt(world).fertility < 1, '上限による切り捨てを含まない対照にする');
  near(returned(fallenAt(world)) + mass(plant), initial + regenerated, '葉の回復も含めて収支が一致する');
});

test('同じ更新で衰弱して枯れた株は、先に落とした分と残存量を重複せず返す', () => {
  const world = nursery(), plant = world.bushes[0];
  Object.assign(plant, { growth: 0.8, vitality: 0.9, reserve: 0.00001 });
  tileAt(world, 10, 10).wear = 1;
  const initial = mass(plant);
  updateBushes(world, 1, warm);
  assert.ok(mass(plant) < initial, '枯死と同じ更新内でも葉が先に減る');
  assert.equal(world.bushes.length, 0);
  assert.equal(world.stats.bushesWithered, 1);
  near(returned(fallenAt(world)), initial, '減少と残存量の合計は更新前の葉量だけ');
  assert.equal(returned(tileAt(world, 10, 10)), 0, '枯死時にも別の場所へ分けて返さない');
  const after = structuredClone(world);
  updateBushes(world, 1, warm);
  assert.deepEqual(world, after, '除かれた株から二度目の払い出しをしない');
});

test('南縁の肥沃度の上限を守り、余りを別セルに移さない', () => {
  const world = nursery(), tile = fallenAt(world);
  Object.assign(world.bushes[0], { reserve: 0.00001 });
  tileAt(world, 10, 10).wear = 1;
  tile.fertility = 0.95;
  const before = structuredClone(world.tiles);
  updateBushes(world, 1, warm);
  assert.equal(tile.litter, 0);
  assert.equal(tile.fertility, 1);
  const index = 11 * world.width + 11;
  assert.deepEqual(world.tiles.filter((_, i) => i !== index), before.filter((_, i) => i !== index));
});

test('地面更新では減った葉がすぐ土に戻り、株を除いた後は補充されない', () => {
  const world = nursery(), plant = world.bushes[0], initial = mass(plant);
  plant.kind = 2;
  tileAt(world, 10, 10).moisture = 0.68;
  for (let i = 0; i < 80; i++) { world.tick += 20; updateGarden(world); }
  const tile = fallenAt(world), fertility = tile.fertility;
  assert.ok(fertility > baseline);
  near(returned(tile) + mass(plant), initial, '失われた葉の量に応じて土が肥える');
  assert.equal(tile.litter, 0);
  world.bushes = [];
  for (let i = 0; i < 40; i++) { world.tick += 20; updateGarden(world); }
  assert.equal(tile.fertility, fertility);
  assert.deepEqual(world.bushes, []);
});
