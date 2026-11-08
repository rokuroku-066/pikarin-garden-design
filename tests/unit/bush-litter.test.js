import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateBushes } from '../../src/simulation/bushes.js';
import { updateGarden } from '../../src/simulation/ecology.js';
import { tileAt } from '../../src/simulation/spatial.js';

const warm = { temperature: 20, growthFactor: 1 };
const cold = { temperature: 2, growthFactor: 0.2 };
// 仕様の葉量を収支の単位に使い、更新式や落葉処理そのものは複製しない。
const mass = plant => plant.growth * (0.12 + 0.88 * plant.vitality);
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-10, message);
const fallenAt = world => tileAt(world, 11, 11); // fixture の shape=431 は南東を選ぶ。

function nursery() {
  const world = createWorld({ seed: 'bush-litter-balance', season: 'winter' });
  world.simulationVersion = 38; // 地上葉の廃止前の計算を明示版で検証する。
  world.trees = []; world.flowers = []; world.seeds = [];
  world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', moisture: 0.34,
    fertility: 1, shade: 0, wear: 0, puddle: 0, litter: 0, twigs: 0 });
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
    { label: '右端', shape: 2, root: [39, 10], expected: [38, 11] },
    { label: '下端', shape: 1, root: [10, 29], expected: [10, 29] },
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
    assert.ok(world.tiles[index].litter > 0, fixture.label);
    near(world.tiles[index].litter + mass(plant), initial, fixture.label);
    assert.deepEqual(world.tiles.filter((_, i) => i !== index), tiles.filter((_, i) => i !== index), fixture.label);
    assert.equal(world.rngState, rng);
    assert.deepEqual(world, repeated, fixture.label);
  }
});

test('以前から根元にある落葉は移さず、新しい落葉だけを同じ南縁へ加える', () => {
  const world = nursery(), plant = world.bushes[0], root = tileAt(world, 10, 10);
  root.litter = 0.37; root.twigs = 0.28; fallenAt(world).litter = 0.11;
  const before = structuredClone(root), initial = mass(plant);
  for (let i = 0; i < 40; i++) updateBushes(world, 0, cold);
  assert.deepEqual(root, before);
  near(fallenAt(world).litter - 0.11 + mass(plant), initial, '既存材料を動かしたり収支へ重ねたりしない');
  assert.ok(fallenAt(world).litter > 0.11);
});

test('一定の健康な株と回復中の株は、時間や段階の進行だけで落葉を増やさない（CHECK-23）', () => {
  const stable = nursery(), recovering = nursery();
  Object.assign(recovering.bushes[0], { growth: 0.6, vitality: 0.2 });
  const initial = mass(recovering.bushes[0]);
  for (let i = 0; i < 240; i++) {
    for (const world of [stable, recovering]) { world.tick += 20; updateBushes(world, 1, warm); }
  }
  assert.equal(mass(stable.bushes[0]), 1);
  assert.ok(mass(recovering.bushes[0]) > initial);
  assert.ok(stable.tiles.every(tile => tile.litter === 0));
  assert.ok(recovering.tiles.every(tile => tile.litter === 0));
});

test('寒さで実際の葉量が減ると南縁へ落ちるが、根の蓄えと成長履歴は保つ', () => {
  const world = nursery(), plant = world.bushes[0], initial = mass(plant), reserve = plant.reserve;
  for (let i = 0; i < 180; i++) updateBushes(world, 0, cold);
  assert.equal(plant.id, 0);
  assert.equal(plant.growth, 1, '寒さを理由に成長履歴そのものを縮めない');
  assert.ok(plant.reserve >= reserve);
  assert.ok(plant.vitality < 0.5);
  assert.ok(fallenAt(world).litter > 0.16, '成熟した株の実際の衰えが一束につながる');
  near(fallenAt(world).litter + mass(plant), initial, '残る葉と落ちた葉の合計を保つ');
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
    near(fallenAt(world).litter + mass(plant), initial, stress);
    const index = 11 * world.width + 11;
    assert.deepEqual({ ...fallenAt(world), litter: tiles[index].litter }, tiles[index], '落葉以外の着地先の状態は変えない');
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
    const fallen = fallenAt(world).litter, beforeRecovery = mass(plant);
    assert.ok(fallen > 0);
    for (let i = 0; i < 100; i++) updateBushes(world, 1, warm);
    assert.equal(fallenAt(world).litter, fallen);
    assert.ok(mass(plant) > beforeRecovery);
    regenerated += mass(plant) - beforeRecovery;
  }
  assert.ok(fallenAt(world).litter < 1, '上限による切り捨てを含まない対照にする');
  near(fallenAt(world).litter + mass(plant), initial + regenerated, '葉の回復も含めて収支が一致する');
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
  near(fallenAt(world).litter, initial, '減少と残存量の合計は更新前の葉量だけ');
  assert.equal(tileAt(world, 10, 10).litter, 0, '枯死時にも別の場所へ分けて返さない');
  const after = structuredClone(world);
  updateBushes(world, 1, warm);
  assert.deepEqual(world, after, '除かれた株から二度目の払い出しをしない');
});

test('南縁の落葉上限を守り、満杯でも別セルや肥沃度へ勝手に追加しない', () => {
  const world = nursery(), tile = fallenAt(world);
  Object.assign(world.bushes[0], { reserve: 0.00001 });
  tileAt(world, 10, 10).wear = 1;
  Object.assign(tile, { litter: 0.95, fertility: 0.5 });
  const before = structuredClone(world.tiles);
  updateBushes(world, 1, warm);
  assert.equal(tile.litter, 1);
  assert.equal(tile.fertility, 0.5);
  const index = 11 * world.width + 11;
  assert.deepEqual(world.tiles.filter((_, i) => i !== index), before.filter((_, i) => i !== index));
});

test('地面更新では落葉が分解して土へ戻り、株を除いた後も補充されない', () => {
  const world = nursery();
  world.bushes[0].kind = 2;
  Object.assign(tileAt(world, 10, 10), { moisture: 0.68, fertility: 0.6 });
  fallenAt(world).fertility = 0.6;
  for (let i = 0; i < 80; i++) { world.tick += 20; updateGarden(world); }
  const tile = fallenAt(world);
  assert.ok(tile.litter > 0.16, '実際の分解と同時に一束以上が残る');
  world.bushes = [];
  // ここからは分解だけの還元率を調べる。34の別規則である葉輸送を湿潤条件で止める。
  for (const ground of world.tiles) if (ground.terrain === 'land') ground.puddle = 1;
  const litter = tile.litter, fertility = tile.fertility;
  for (let i = 0; i < 40; i++) { world.tick += 20; updateGarden(world); }
  assert.ok(tile.litter < litter && tile.fertility > fertility);
  near(tile.fertility - fertility, (litter - tile.litter) * 0.06, '分解した量だけが土へ戻る');
  assert.deepEqual(world.bushes, []);
});
