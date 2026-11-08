import test from 'node:test';
import assert from 'node:assert/strict';
import { plantLeafGarden, advanceLeafCharacter as advance } from '../support/plant-leaf-fixtures.js';
import { plantLeafStock, harvestPlantLeaves, PLANT_LEAF_BUNDLE } from '../../src/character/plant-leaves.js';
import { leafGatheringCandidate, canHeapAt } from '../../src/character/leaf-piles.js';
import { addGroundMaterial } from '../../src/simulation/heritage.js';
import { flowerSiteQuality, updateGarden } from '../../src/simulation/ecology.js';
import { applyLeafDrift } from '../../src/simulation/leaf-drift.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { describeAction } from '../../src/ui/narrative.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} ≈ ${b}`);
const plantOf = (world, source) => (source === 'tree' ? world.trees : world.bushes)[0];

for (const source of ['tree', 'bush']) test(`${source}: 実歩行・12tick採葉・葉の特徴・寝床への実運搬（CHECK-93）`, () => {
  const world = plantLeafGarden({ source }), plant = plantOf(world, source);
  advance(world);
  assert.equal(world.character.intent, 'gather');
  assert.equal(world.character.gatherSource, source);
  assert.deepEqual(world.character.gatherTarget, { id: 0, x: 13, y: 10 });
  assert.match(describeAction(world), /葉を集めに/);
  while (world.character.path.length) { advance(world); assert.equal(plant.vitality, 1); }
  assert.equal(world.character.actionTicks, 0);
  advance(world, 11); assert.equal(plant.vitality, 1);
  advance(world);
  close(plantLeafStock(world, source, plant).capacity * (1 - plant.vitality), PLANT_LEAF_BUNDLE);
  assert.equal(world.character.carrying, 'leaf');
  assert.equal(world.character.gatherTarget, null);
  assert.deepEqual(world.character.carriedTraits, { leafWidth: 0.85, branchSpread: 0.2 });
  assert.equal(world.stats.materialsGathered, 1);
  for (let i = 0; i < 100 && !world.stats.nestBuilds; i++) advance(world);
  assert.equal(world.stats.nestBuilds, 1);
  close(world.nest.leaves, 0.16);
  close(world.nest.materialTraits.leafWidth, 0.85);
  assert.ok(world.tiles.every(tile => tile.litter === 0));
  assert.deepEqual(validateWorld(world), { ok: true });
});

test('弱い植物・若芽・休眠と不足量からは採らず、残す健全さを割らない（CHECK-93）', () => {
  for (const source of ['tree', 'bush']) {
    const world = plantLeafGarden({ source }), plant = plantOf(world, source);
    const standing = { x: 12, y: 10 };
    let total = 0;
    for (let i = 0; i < 30; i++) if (harvestPlantLeaves(world, source, plant, standing)) total += 0.16;
    assert.ok(total > 0); assert.ok(plant.vitality >= 0.45);
    assert.equal(harvestPlantLeaves(world, source, plant, standing), null);
    plant.vitality = 1; plant.growth = 0.44;
    assert.equal(plantLeafStock(world, source, plant), null);
    plant.growth = 1; plant.vitality = 0.45;
    assert.equal(plantLeafStock(world, source, plant), null);
    plant.vitality = 1;
    if (source === 'bush') { plant.phase = 'dormant'; assert.equal(plantLeafStock(world, source, plant), null); }
  }
});

test('茂みの残す葉を除いた実量が一束ある境界で、採取量と実葉量の減少が一致する（CHECK-93）', () => {
  const world = plantLeafGarden({ source: 'bush' }), bush = world.bushes[0];
  const standing = { x: 12, y: 10 };
  const leafMass = () => bush.growth * (0.12 + 0.88 * bush.vitality);
  for (const growth of [0.45, 1]) {
    bush.growth = growth;
    const boundary = 0.45 + 0.16 / (growth * 0.88);
    bush.vitality = boundary - 1e-8;
    assert.equal(harvestPlantLeaves(world, 'bush', bush, standing), null);
    bush.vitality = boundary;
    const before = leafMass();
    const harvested = harvestPlantLeaves(world, 'bush', bush, standing);
    assert.equal(harvested.amount, 0.16);
    close(before - leafMass(), harvested.amount);
    close(bush.vitality, 0.45);
    assert.equal(harvestPlantLeaves(world, 'bush', bush, standing), null);
  }
});

test('対象消失・同座標の別ID・体調による中止では採らない（CHECK-93）', () => {
  for (const condition of ['missing', 'replaced', 'hungry']) {
    const world = plantLeafGarden(), plant = world.trees[0];
    advance(world);
    if (condition === 'missing') world.trees = [];
    if (condition === 'replaced') { world.trees[0] = { ...plant, id: 1 }; world.nextTreeId = Math.max(2, world.nextTreeId); }
    if (condition === 'hungry') world.character.hunger = 48;
    advance(world);
    assert.equal(plant.vitality, 1); assert.equal(world.stats.materialsGathered, 0);
    assert.equal(world.character.carrying, null);
    assert.equal(world.character.gatherTarget, null);
  }
});

test('採取済みの葉は中断時に足元の土へ返し、葉山を残さない（CHECK-93）', () => {
  const world = plantLeafGarden(); advance(world);
  for (let i = 0; i < 50 && !world.character.carrying; i++) advance(world);
  assert.equal(world.character.carrying, 'leaf');
  const tile = tileAt(world, world.character.x, world.character.y), fertility = tile.fertility;
  world.character.hunger = 48; advance(world);
  assert.equal(world.character.carrying, null); assert.equal(tile.litter, 0);
  close(tile.fertility - fertility, 0.16 * 0.06);
  advance(world); close(tile.fertility - fertility, 0.16 * 0.06);
});

test('計算39では供給・環境更新から地上葉を作らず、葉寄せと移送もしない（CHECK-93）', () => {
  const world = plantLeafGarden();
  const tile = tileAt(world, 13, 10), fertility = tile.fertility;
  addGroundMaterial(world, tile, 'leaf', 0.3, world.trees[0]);
  close(tile.fertility - fertility, 0.3 * 0.06); assert.equal(tile.litter, 0);
  for (let i = 0; i < 100; i++) updateGarden(world);
  assert.ok(world.tiles.every(item => item.litter === 0));
  assert.equal(leafGatheringCandidate(world), null);
  assert.equal(canHeapAt(world, { x: 12, y: 10 }), false);
  assert.equal(applyLeafDrift(world).total, 0);
  const noLeaves = flowerSiteQuality(tile, 1, null, 39);
  assert.equal(flowerSiteQuality({ ...tile, litter: 1 }, 1, null, 39), noLeaves);
});

test('旧38の地上葉供給と被覆を保持し、新しい採葉は選ばない（CHECK-93）', () => {
  const world = plantLeafGarden({ version: 38 }), tile = tileAt(world, 13, 10);
  addGroundMaterial(world, tile, 'leaf', 0.3, world.trees[0]);
  close(tile.litter, 0.3); assert.equal(plantLeafStock(world, 'tree', world.trees[0]), null);
  assert.ok(flowerSiteQuality({ ...tile, litter: 1 }, 1, null, 38) < flowerSiteQuality(tile, 1, null, 38));
});
