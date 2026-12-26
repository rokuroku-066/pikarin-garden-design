import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { initializeBushes, updateBushes, bushCoverMap, bushCrowdsPoint } from '../../src/simulation/bushes.js';
import { distance, isWalkable, tileAt, tileIndex } from '../../src/simulation/spatial.js';
import { randomInt } from '../../src/core/random.js';
import { MAX_BUSHES } from '../../src/core/config.js';

const spring = { temperature: 17, growthFactor: 1 };
const winter = { temperature: 2, growthFactor: 0.2 };
const newKeys = ['bushes', 'nextBushId'];
const newStats = ['bushesBloomed', 'bushesSeeded', 'bushesWithered'];

function withoutBushes(world) {
  const copy = structuredClone(world);
  for (const key of newKeys) delete copy[key];
  for (const key of newStats) delete copy.stats[key];
  return copy;
}

function bush(id = 0, x = 10, y = 10) {
  return { id, x, y, shape: 12345 + id, kind: 0, growth: 0.7, vitality: 0.8,
    reserve: 0.65, phase: 'bud', progress: 0.5 };
}

function nursery() {
  const world = createWorld({ seed: '茂みの局所循環' });
  world.trees = [];
  world.flowers = [];
  for (const tile of world.tiles) {
    Object.assign(tile, { terrain: 'land', moisture: 0.34, fertility: 0.8, shade: 0,
      wear: 0, puddle: 0 });
  }
  world.bushes = [bush()];
  world.nextBushId = 1;
  for (const key of newStats) world.stats[key] = 0;
  return world;
}

test('茂みの初期配置は乱数・植物・地面・経路・履歴を保持する', () => {
  const original = withoutBushes(createWorld({ seed: '茂みの再現性' }));
  const first = initializeBushes(structuredClone(original));
  const second = initializeBushes(structuredClone(original));
  assert.deepEqual(withoutBushes(first), original);
  assert.deepEqual(first, second);
  assert.equal(first.bushes.length, 4);
  assert.equal(first.nextBushId, 4);
  assert.equal(first.stats.bushesBloomed, 0, '初期の開花を過去の活動として加算しない');
  assert.ok(first.bushes.some(plant => plant.growth >= 0.8 && plant.phase === 'bloom'));
  assert.ok(first.bushes.some(plant => plant.growth < 0.45 && plant.phase === 'sprout'));
});

test('3気候の初期株は豊かさに応じ3〜5株で、木・寝床・他の茂みとの間隔を保つ', () => {
  for (const climate of ['mild', 'dry', 'wet']) for (const [richness, count] of [['sparse', 3], ['balanced', 4], ['lush', 5]]) {
    const world = createWorld({ seed: '茂みの配置', climate, richness });
    assert.equal(world.bushes.length, count, `${climate}/${richness}`);
    for (const plant of world.bushes) {
      assert.equal(isWalkable(world, plant.x, plant.y), true);
      assert.ok(distance(plant, world.nest) >= 3);
      assert.ok(world.trees.every(tree => distance(tree, plant) >= 3));
      assert.ok(world.flowers.every(flower => distance(flower, plant) > 0));
      assert.ok(world.bushes.every(other => other.id === plant.id || distance(other, plant) >= 4));
      assert.ok(Number.isInteger(plant.shape) && plant.shape >= 0 && plant.shape <= 0xffffffff);
    }
  }
});

test('配置する土地がない庭は既存対象を動かさず、0株を受け入れる', () => {
  const world = withoutBushes(nursery());
  for (const tile of world.tiles) tile.wear = 1;
  const before = structuredClone(world);
  initializeBushes(world);
  assert.deepEqual(withoutBushes(world), before);
  assert.deepEqual(world.bushes, []);
  assert.equal(world.nextBushId, 0);
});

test('適地の株は成長・開花し、光不足は進行を抑え、乾燥と踏圧は蓄えと大きさを減らす', () => {
  const good = nursery(), dark = nursery(), dry = nursery(), trampled = nursery();
  tileAt(dry, 10, 10).moisture = 0;
  tileAt(trampled, 10, 10).wear = 1;
  for (let i = 0; i < 90; i++) {
    updateBushes(good, 1, spring);
    updateBushes(dark, 0, spring);
    updateBushes(dry, 1, spring);
    updateBushes(trampled, 1, spring);
  }
  assert.ok(good.bushes[0].growth > dark.bushes[0].growth);
  assert.ok(dark.bushes[0].growth >= 0.7);
  assert.equal(good.stats.bushesBloomed, 1);
  assert.equal(good.diary.filter(entry => entry.type === 'bush-bloom').length, 1);
  for (const world of [dry, trampled]) {
    assert.equal(world.stats.bushesBloomed, 0);
    assert.ok(world.bushes[0].growth < 0.7);
    assert.ok(world.bushes[0].reserve < 0.65);
  }
  assert.equal(dark.stats.bushesBloomed, 0);
});

test('小株は実際に成長してから開花し、初期から成熟株として結実しない', () => {
  const world = nursery();
  Object.assign(world.bushes[0], { growth: 0.12, phase: 'sprout', progress: 0.99 });
  for (let i = 0; i < 100; i++) updateBushes(world, 1, spring);
  assert.equal(world.bushes[0].phase, 'sprout');
  assert.equal(world.stats.bushesBloomed, 0);
  assert.equal(world.stats.bushesSeeded, 0);
  for (let i = 0; i < 2500 && world.stats.bushesBloomed === 0; i++) updateBushes(world, 1, spring);
  assert.ok(world.bushes[0].growth >= 0.45);
  assert.equal(world.stats.bushesBloomed, 1);
});

test('冬と暗さだけでは蓄えを失わず、同じ株が春に休眠から戻る', () => {
  const world = nursery();
  Object.assign(world.bushes[0], { phase: 'dormant', progress: 0.4 });
  for (let i = 0; i < 720; i++) updateBushes(world, 0, winter);
  assert.equal(world.bushes.length, 1);
  assert.equal(world.bushes[0].id, 0);
  assert.equal(world.bushes[0].phase, 'dormant');
  assert.equal(world.bushes[0].progress, 0.4);
  assert.ok(world.bushes[0].reserve >= 0.65);
  for (let i = 0; i < 300 && world.bushes[0].phase === 'dormant'; i++) updateBushes(world, 1, spring);
  assert.notEqual(world.bushes[0].phase, 'dormant');
  assert.equal(world.stats.bushesWithered, 0);
});

test('湿った適地のつぼみは冬の低い健全さだけで進行を失わず、春に開花を続ける', () => {
  const world = nursery();
  const plant = world.bushes[0];
  Object.assign(plant, { kind: 2, phase: 'bud', progress: 0.4 });
  Object.assign(tileAt(world, 10, 10), { moisture: 0.68, fertility: 0.35, shade: 0.3, puddle: 1 });
  for (let i = 0; i < 720; i++) updateBushes(world, 0, winter);
  assert.ok(plant.vitality < 0.12, '冬には地上部の活力が下がる条件を確認する');
  assert.ok(plant.reserve > 0.65, '土地の適性と地下の蓄えは保たれている');
  assert.equal(plant.phase, 'bud');
  assert.equal(plant.progress, 0.4);
  assert.equal(world.stats.bushesBloomed, 0);
  for (let i = 0; i < 150 && world.stats.bushesBloomed === 0; i++) updateBushes(world, 1, spring);
  assert.equal(world.stats.bushesBloomed, 1);
  assert.equal(plant.phase, 'bloom');
  assert.equal(plant.id, 0);
});

test('短い悪条件から回復し、長い不適地では縮小と枯死の生体量だけを土へ戻す', () => {
  const recovered = nursery(), harmed = nursery();
  const leafMass = plant => plant.growth * (0.12 + 0.88 * plant.vitality);
  for (const world of [recovered, harmed]) {
    world.bushes[0].growth = 0.9;
    tileAt(world, 10, 10).wear = 1;
  }
  const initialMass = leafMass(harmed.bushes[0]);
  tileAt(harmed, 9, 11).fertility = 0.4;
  for (let i = 0; i < 720; i++) {
    updateBushes(recovered, 1, spring);
    updateBushes(harmed, 1, spring);
  }
  const reserve = recovered.bushes[0].reserve, growth = recovered.bushes[0].growth;
  assert.ok(reserve > 0 && reserve < 0.65);
  assert.ok(growth < 0.9);
  assert.ok(Math.abs((tileAt(harmed, 9, 11).fertility - 0.4) / 0.06 + leafMass(harmed.bushes[0]) - initialMass) < 1e-10);
  tileAt(recovered, 10, 10).wear = 0;
  for (let i = 0; i < 600; i++) updateBushes(recovered, 1, spring);
  assert.ok(recovered.bushes[0].reserve > reserve);
  assert.ok(recovered.bushes[0].growth > growth);
  for (let i = 0; i < 5500 && harmed.bushes.length; i++) updateBushes(harmed, 1, spring);
  assert.equal(harmed.bushes.length, 0);
  assert.equal(harmed.stats.bushesWithered, 1);
  assert.ok(Math.abs((tileAt(harmed, 9, 11).fertility - 0.4) / 0.06 - initialMass) < 1e-10);
  assert.equal(harmed.diary.filter(entry => entry.type === 'bush-wither').length, 1);
  const before = structuredClone(harmed);
  updateBushes(harmed, 1, spring);
  assert.deepEqual(harmed, before, '枯死と落葉を二重計上しない');
});

test('実在株の結実から近隣へ一株だけ広がり、新株は保存された形を持つ小さな芽になる', () => {
  const world = nursery();
  Object.assign(world.bushes[0], { phase: 'seed', progress: 0.99999 });
  const parent = world.bushes[0];
  updateBushes(world, 1, spring);
  assert.equal(world.bushes.length, 2);
  assert.equal(world.stats.bushesSeeded, 1);
  assert.equal(parent.phase, 'dormant');
  const child = world.bushes[1];
  assert.ok(distance(parent, child) >= 4 && distance(parent, child) <= 6);
  assert.equal(child.kind, parent.kind);
  assert.equal(child.growth, 0.12);
  assert.equal(child.reserve, 0.45);
  assert.equal(child.phase, 'sprout');
  assert.equal(child.progress, 0, '誕生した更新内で二度進行しない');
  assert.equal(child.id, 1);
  const shape = child.shape;
  updateBushes(world, 1, spring);
  assert.equal(child.shape, shape);
  assert.equal(world.stats.bushesSeeded, 1);
});

test('上限では増えず、後方の枯株を除いた同じ更新で空いた場所へ定着できる', () => {
  const world = nursery();
  for (const tile of world.tiles) tile.moisture = 0.33;
  const parent = world.bushes[0];
  Object.assign(parent, { phase: 'seed', progress: 0.99999 });
  for (const x of [2, 6, 10, 14, 18, 22]) world.bushes.push({ ...bush(world.nextBushId++, x, 2), phase: 'dormant' });
  let landing;
  for (let i = 0; i < 100; i++) {
    const before = world.rngState;
    const point = { x: parent.x + randomInt(world, 13) - 6, y: parent.y + randomInt(world, 13) - 6 };
    if (point.x < 2 || point.y < 2 || point.x >= world.width - 2 || point.y >= world.height - 2
      || distance(point, parent) < 4 || distance(point, parent) > 6 || distance(point, world.nest) < 3
      || world.bushes.some(plant => distance(point, plant) < 4)) continue;
    landing = point;
    world.rngState = before;
    break;
  }
  assert.ok(landing);
  const doomedId = world.nextBushId++;
  world.bushes.push({ ...bush(doomedId, landing.x, landing.y), kind: 2,
    phase: 'dormant', reserve: 0.0000001 });
  assert.equal(world.bushes.length, MAX_BUSHES);
  const full = structuredClone(world);
  full.bushes.at(-1).reserve = 0.65;
  const rng = full.rngState;
  updateBushes(full, 1, spring);
  assert.equal(full.bushes.length, MAX_BUSHES);
  assert.equal(full.stats.bushesSeeded, 0);
  assert.equal(full.rngState, rng);
  const reversed = structuredClone(world);
  reversed.bushes.reverse();
  updateBushes(world, 1, spring);
  updateBushes(reversed, 1, spring);
  assert.equal(world.bushes.length, MAX_BUSHES);
  assert.equal(world.stats.bushesWithered, 1);
  assert.equal(world.stats.bushesSeeded, 1);
  assert.equal(world.bushes.some(plant => plant.id === doomedId), false);
  const child = world.bushes.find(plant => distance(plant, landing) === 0);
  assert.equal(child.kind, 0);
  assert.equal(child.id, doomedId + 1);
  assert.deepEqual(world.bushes.toSorted((a, b) => a.id - b.id), reversed.bushes.toSorted((a, b) => a.id - b.id));
  assert.equal(world.rngState, reversed.rngState);
});

test('種は不適地に定着せず、株も種もない世界へ暦や初期化で補充しない', () => {
  const world = nursery();
  for (const tile of world.tiles) tile.moisture = 0;
  tileAt(world, 10, 10).moisture = 0.34;
  Object.assign(world.bushes[0], { phase: 'seed', progress: 0.99999 });
  updateBushes(world, 1, spring);
  assert.equal(world.bushes.length, 1);
  assert.equal(world.bushes[0].phase, 'dormant');
  assert.equal(world.stats.bushesSeeded, 0);
  world.bushes = [];
  world.tick += 2400 * 240;
  initializeBushes(world);
  for (let i = 0; i < 100; i++) updateBushes(world, 1, spring);
  assert.deepEqual(world.bushes, []);
  assert.equal(world.nextBushId, 1);
  assert.equal(world.stats.bushesSeeded, 0);
});

test('茂みの被覆は地図端や株の重なり、蓄え切れを含めて各マスで全株を調べた値と一致する', () => {
  const world = nursery();
  world.bushes = [
    { ...bush(0, 0, 0), growth: 1, vitality: 1 },
    bush(1, 1, 0),
    bush(2, world.width - 1, world.height - 1),
    { ...bush(3, 5, 5), reserve: 0 },
    { ...bush(4, 9, 7), growth: 2 / 3 },
  ];
  const cover = bushCoverMap(world);
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    let expected = 0;
    for (const plant of world.bushes) {
      if (plant.reserve <= 0) continue;
      const extent = 1 + plant.growth * 1.5;
      expected += Math.max(0, 1 - distance(plant, { x, y }) / extent) * plant.growth * plant.vitality;
    }
    assert.equal(cover[tileIndex(world, x, y)], Math.min(1, expected), `${x}, ${y}`);
  }
});

test('被覆と木への競合範囲は衰弱で縮み、地形・通行・世界乱数を変更しない', () => {
  const world = nursery();
  const plant = world.bushes[0];
  Object.assign(plant, { growth: 0.8, vitality: 1 });
  const before = structuredClone(world);
  const cover = bushCoverMap(world);
  const root = tileIndex(world, 10, 10);
  assert.equal(cover[root], 0.8);
  assert.ok(cover[root + 2] > 0);
  assert.equal(cover[root + 3], 0);
  assert.equal(bushCrowdsPoint(world, { x: 12, y: 10 }), true);
  assert.equal(isWalkable(world, 10, 10), true);
  assert.deepEqual(world, before);
  Object.assign(plant, { growth: 0.1, vitality: 0.1 });
  assert.ok(bushCoverMap(world)[root] < 0.02);
  assert.equal(bushCrowdsPoint(world, { x: 12, y: 10 }), false);
  assert.equal(bushCrowdsPoint(world, { x: 10, y: 10 }), true);
  plant.reserve = 0;
  assert.equal(bushCoverMap(world)[root], 0);
  assert.equal(bushCrowdsPoint(world, { x: 10, y: 10 }), false);
});

test('近くの木との空間競合は生育を弱め、同じ初期状態の更新は一致する', () => {
  const open = nursery(), crowded = nursery();
  crowded.trees = [{ id: 0, x: 13, y: 10, growth: 1, vitality: 1 }];
  const copy = structuredClone(crowded);
  for (let i = 0; i < 400; i++) {
    updateBushes(open, 1, spring);
    updateBushes(crowded, 1, spring);
    updateBushes(copy, 1, spring);
  }
  assert.ok(open.bushes[0].growth > crowded.bushes[0].growth);
  assert.deepEqual(crowded, copy);
});
