import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { flowerSiteQuality, initializeGarden, updateFlowers as updateFlowersRaw } from '../../src/simulation/ecology.js';
import { flowerRootCounts, FLOWER_UPKEEP } from '../../src/simulation/dispersal.js';
import { randomInt } from '../../src/core/random.js';
import { MAX_FLOWERS, FLOWER_LIGHT_CAPACITY } from '../../src/core/config.js';
import { distance, tileAt } from '../../src/simulation/spatial.js';

// 各既存シナリオの実更新後に、未初期化の受取光がNaNになっていないことも確認する。
function updateFlowers(world, ...args) {
  updateFlowersRaw(world, ...args);
  assert.ok(world.flowers.every(flower => Number.isFinite(flower.lightReserve)
    && flower.lightReserve >= 0 && flower.lightReserve <= FLOWER_LIGHT_CAPACITY), '全実在株の受取光は有限で上限内');
}

const spring = { temperature: 17, growthFactor: 1 };
const winter = { temperature: 2, growthFactor: 0.2 };

function nursery() {
  const world = createWorld({ seed: '花の根の蓄え' });
  for (const tile of world.tiles) if (tile.terrain === 'land') {
    Object.assign(tile, { moisture: 0.34, fertility: 0.8, shade: 0, wear: 0, puddle: 0, litter: 0 });
  }
  world.flowers = [{ lightReserve: 0, id: 0, x: 10, y: 10, kind: 0,
    phase: 'dormant', progress: 0, vitality: 0.75, reserve: 0.65 }];
  world.nextFlowerId = 1;
  return world;
}

test('根は縦横だけで土を分け、隣が枯れた次の更新から取り分が戻る。順序と地図端に依存しない', () => {
  const w = nursery(), [center] = w.flowers;
  const ground = tileAt(w, 10, 10);
  Object.assign(ground, { shade: 0.6, fertility: 0.3 });
  const quality = flowerSiteQuality(ground, 0, null, w.simulationVersion);
  assert.ok(quality > FLOWER_UPKEEP && quality / 2 < FLOWER_UPKEEP);
  w.flowers.push({ ...center, id: 1, x: 11, reserve: 0.000001 }, { ...center, id: 2, x: 9, y: 9 });
  tileAt(w, 11, 10).wear = 1;
  const reversed = structuredClone(w);
  reversed.flowers.reverse();
  const initial = center.reserve;
  for (const garden of [w, reversed]) updateFlowers(garden, 0, spring);
  assert.equal(w.flowers.length, 2);
  assert.deepEqual(w.flowers, reversed.flowers.reverse());
  assert.equal(center.reserve, initial + (quality / 2 - FLOWER_UPKEEP) * 0.002);
  const previous = center.reserve;
  updateFlowers(w, 0, spring);
  assert.equal(center.reserve, previous + (quality - FLOWER_UPKEEP) * 0.002);
  w.flowers = [{ x: w.width - 1, y: 0 }, { x: 0, y: 1 }];
  const counts = flowerRootCounts(w);
  assert.equal(counts[w.width - 1], 1);
  assert.equal(counts[w.width], 1);
});

test('野生の種は隣の株との取り分が足りるまで待ち、手植えの発芽条件は変わらない', () => {
  const w = nursery();
  const ground = tileAt(w, 10, 11);
  Object.assign(ground, { shade: 0.6, fertility: 0.3 });
  w.flowerSeeds = [{ id: 0, x: 10, y: 11, age: 240, flight: 0, kind: 0 }];
  w.nextFlowerSeedId = 1;
  const planted = structuredClone(w);
  planted.flowerSeeds[0].plantedBy = 'player';
  updateFlowers(w, 1, spring);
  updateFlowers(planted, 1, spring);
  assert.equal(w.flowerSeeds.length, 1);
  assert.equal(planted.flowers.at(-1).plantedBy, 'player');
  assert.equal(planted.flowers[0].reserve, w.flowers[0].reserve, '発芽と同じ更新では養分を分けない');
  w.flowers = [];
  updateFlowers(w, 1, spring);
  assert.equal(w.flowers[0].originSeedId, 0);
});

test('寒さと暗さだけでは花の蓄えが減らず、冬を越した同じ株が再開する', () => {
  const world = nursery();
  const flower = world.flowers[0];
  for (let update = 0; update < 720; update++) updateFlowers(world, 0, winter);
  assert.equal(world.flowers.length, 1);
  assert.equal(flower.phase, 'dormant');
  assert.equal(flower.progress, 0);
  assert.ok(flower.reserve >= 0.65);
  assert.equal(world.stats.flowersWithered, 0);
  for (let update = 0; update < 200 && flower.phase === 'dormant'; update++) updateFlowers(world, 1, spring);
  assert.equal(world.flowers[0].id, 0);
  assert.notEqual(flower.phase, 'dormant');
});

test('一時的な踏圧の後には蓄えが回復し、長く続いた踏圧だけが枯死と場所の解放になる', () => {
  const recovered = nursery();
  const harmed = nursery();
  tileAt(recovered, 10, 10).wear = 1;
  tileAt(harmed, 10, 10).wear = 1;
  const beforeFertility = tileAt(harmed, 10, 10).fertility;
  for (let update = 0; update < 600; update++) {
    updateFlowers(recovered, 1, spring);
    updateFlowers(harmed, 1, spring);
  }
  const depleted = recovered.flowers[0].reserve;
  assert.ok(depleted > 0 && depleted < 0.65);
  tileAt(recovered, 10, 10).wear = 0;
  for (let update = 0; update < 1400; update++) {
    updateFlowers(recovered, 1, spring);
    updateFlowers(harmed, 1, spring);
  }
  assert.ok(recovered.flowers.find(flower => flower.id === 0).reserve > depleted);
  assert.equal(harmed.flowers.length, 0);
  assert.equal(harmed.stats.flowersWithered, 1);
  assert.equal(tileAt(harmed, 10, 10).litter, 0);
  assert.equal(tileAt(harmed, 10, 10).fertility, Math.min(1, beforeFertility + 0.04 * 0.06));
  assert.equal(harmed.diary.filter(event => event.type === 'flower-wither').length, 1);
  assert.match(harmed.diary.at(-1).text, /11, 11/);
  updateFlowers(harmed, 1, spring);
  assert.equal(harmed.stats.flowersWithered, 1, '同じ株の枯死を二重計上しない');
  assert.equal(tileAt(harmed, 10, 10).litter, 0);
  assert.equal(tileAt(harmed, 10, 10).fertility, Math.min(1, beforeFertility + 0.04 * 0.06));
});

test('乾燥・濃い木陰・冠水の不適性が継続すると蓄えを消耗する', () => {
  for (const damage of [{ moisture: 0 }, { shade: 1, fertility: 0.4 }, { moisture: 0.9, puddle: 1 }]) {
    const world = nursery();
    const flower = world.flowers[0];
    flower.reserve = 0.02;
    Object.assign(tileAt(world, 10, 10), damage);
    for (let update = 0; update < 400 && world.flowers.length; update++) updateFlowers(world, 1, spring);
    assert.equal(world.flowers.length, 0, JSON.stringify(damage));
    assert.equal(world.stats.flowersWithered, 1);
  }
});

for (const version of [39, 40]) test(`計算${version}: 上限の枯株が空けた適地へ有限な種が定着する`, () => {
  const world = nursery();
  world.simulationVersion = version;
  const parent = world.flowers[0];
  Object.assign(parent, { phase: 'seed', progress: 0.99999 });
  let landing;
  for (let attempt = 0; attempt < 40; attempt++) {
    const before = world.rngState;
    const point = { x: parent.x + randomInt(world, 7) - 3, y: parent.y + randomInt(world, 7) - 3 };
    if (tileAt(world, point.x, point.y)?.terrain !== 'land' || distance(point, parent) === 0
      || distance(point, world.nest) < 2) continue;
    landing = point;
    world.rngState = before;
    break;
  }
  assert.ok(landing);
  for (let index = 0; world.flowers.length < MAX_FLOWERS - 1; index++) {
    const point = { x: index % world.width, y: Math.floor(index / world.width) };
    if (world.tiles[index].terrain !== 'land' || distance(point, parent) === 0
      || distance(point, landing) === 0) continue;
    world.flowers.push({ lightReserve: 0, id: world.nextFlowerId++, ...point, kind: 0,
      phase: 'dormant', progress: 0, vitality: 0.75, reserve: 0.65 });
  }
  const doomedId = world.nextFlowerId++;
  world.flowers.push({ lightReserve: 0, id: doomedId, ...landing, kind: 2,
    phase: 'dormant', progress: 0, vitality: 0.1, reserve: 0.000001 });
  if (version >= 40) {
    // 現行は先に飛行を終えた種が空席を待つ。新しく成熟する種は即時出生しない。
    world.flowerSeeds = [{ id: 0, ...landing, kind: 0, age: 240, flight: 0 }];
    world.nextFlowerSeedId = 1;
  }
  const reversed = structuredClone(world);
  reversed.flowers.reverse();
  updateFlowers(world, 1, spring);
  updateFlowers(reversed, 1, spring);
  if (version >= 40) {
    assert.equal(world.flowers.length, MAX_FLOWERS - 1, '枯死を確認した次の更新から着地種が空間を使う');
    assert.equal(world.stats.flowersSeeded, 0);
    assert.equal(world.stats.windSeedsReleased, 2, '成熟した親からの種は別に飛びはじめる');
    updateFlowers(world, 1, spring);
    updateFlowers(reversed, 1, spring);
  }
  assert.equal(world.flowers.length, MAX_FLOWERS);
  assert.equal(world.stats.flowersWithered, 1);
  assert.equal(world.stats.flowersSeeded, 1);
  assert.equal(world.flowers.some(flower => flower.id === doomedId), false);
  const child = world.flowers.find(flower => distance(flower, landing) === 0);
  assert.equal(child.kind, 0);
  assert.equal(child.reserve, 0.4);
  assert.equal(child.phase, 'sprout');
  assert.equal(child.progress, 0, '生まれた更新内では二度目の生育を行わない');
  assert.equal(new Set(world.flowers.map(flower => flower.y * world.width + flower.x)).size, MAX_FLOWERS);
  assert.deepEqual(world.flowers.toSorted((a, b) => a.id - b.id),
    reversed.flowers.toSorted((a, b) => a.id - b.id));
  assert.equal(world.rngState, reversed.rngState);
});

for (const version of [39, 40]) test(`計算${version}: 種は種類ごとの土地適性が不足する場所へ定着しない`, () => {
  const dryKind = nursery();
  const wetKind = nursery();
  for (const world of [dryKind, wetKind]) {
    world.simulationVersion = version;
    for (const tile of world.tiles) if (tile.terrain === 'land') tile.moisture = 0.9;
    Object.assign(world.flowers[0], { phase: 'seed', progress: 0.99999 });
  }
  tileAt(dryKind, 10, 10).moisture = 0.34;
  wetKind.flowers[0].kind = 2;
  updateFlowers(dryKind, 1, spring);
  updateFlowers(wetKind, 1, spring);
  if (version >= 40) {
    assert.equal(dryKind.flowerSeeds.length, 2);
    assert.equal(wetKind.flowerSeeds.length, 2);
    assert.equal(wetKind.flowers.length, 1);
    for (let step = 0; step < 20; step++) {
      dryKind.tick += 20; wetKind.tick += 20;
      updateFlowers(dryKind, 1, spring);
      updateFlowers(wetKind, 1, spring);
    }
  }
  assert.equal(dryKind.flowers[0].phase, 'dormant', '親の結実は完了している');
  assert.equal(dryKind.flowers.length, 1);
  assert.equal(dryKind.stats.flowersSeeded, 0);
  if (version < 40) assert.equal(wetKind.flowers.length, 2);
  else assert.ok(wetKind.flowers.length >= 2 && wetKind.flowers.length <= 3);
  assert.equal(wetKind.flowers[1].kind, 2);
});

test('既存の花と履歴を保ったまま蓄えと枯死集計だけを補完する', () => {
  const world = nursery();
  delete world.flowers[0].reserve;
  delete world.stats.flowersWithered;
  const before = structuredClone(world);
  initializeGarden(world);
  assert.equal(world.flowers[0].reserve, 0.65);
  assert.equal(world.stats.flowersWithered, 0);
  const restored = structuredClone(world);
  delete restored.flowers[0].reserve;
  delete restored.stats.flowersWithered;
  assert.deepEqual(restored, before);
  assert.deepEqual(initializeGarden(structuredClone(world)), world);
});
