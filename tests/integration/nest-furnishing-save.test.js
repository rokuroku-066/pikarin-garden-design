import { nestStructure } from '../support/garden-traits.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';

import { FURNISHING_TASKS } from '../../src/simulation/nest-furnishing.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

const empty = () => ({ pillow: 0, mat: 0, frame: 0, decor: 0, roof: 0, loft: 0, order: 0 });

function roundTrip(world) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const result = loadWorld(store);
  assert.deepEqual(result.world, world);
  return result.world;
}

function furnished() {
  const world = createWorld({ seed: '寝床の仕立て保存', richness: 'lush' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .8,
    moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, twigs: 0 });
  Object.assign(world.nest, { x: 14, y: 10, leaves: 2, twigs: 2, repairs: 3, dampExposure: 0,
    furnishings: { pillow: .16, mat: .12, frame: .24, decor: .08, roof: 0, loft: .2, order: .2 } });
  Object.assign(world.character, { x: 14, y: 9, previousX: 14, previousY: 9,
    action: 'nestWork', intent: 'nestWork', target: { x: 14, y: 9 }, path: [], actionTicks: 0, moveCooldown: 0,
    nestTask: 'pillow', lastNestWorkTick: 0, hunger: 10, energy: 90, light: 90, wetness: 0,
    carrying: null, carryingFrom: null, fruitHeritage: null, carriedTraits: null,
    materialKind: null, gatherSource: null, cutTarget: null, lightTarget: null,
    inspectKind: null, inspectFlowerId: null, lastDecisionTick: 601, lastBuildTick: 601, lastLeisureTick: 601,
    memory: [], experiences: [] });
  updateNestComfort(world);
  return world;
}

test('仕立ての欠落・過量・総量を超える内訳と矛盾する作業を拒否し、保存を変更しない（CHECK-87）', () => {
  const invalid = [
    w => { delete w.nest.furnishings; },
    w => { w.nest.furnishings = null; },
    w => { delete w.nest.furnishings.order; },
    w => { w.nest.furnishings.pillow = .32001; },
    w => { w.nest.furnishings.mat = .24001; },
    w => { w.nest.furnishings.frame = .48001; },
    w => { w.nest.furnishings.decor = .16001; },
    w => { w.nest.furnishings.loft = 1.01; },
    w => { w.nest.furnishings.order = -.01; },
    w => { w.nest.furnishings.decor = NaN; },
    w => { w.nest.leaves = .16; },
    w => { w.nest.twigs = .24; },
    w => { w.abandonedNests = [{ ...nestStructure(), x: 1, y: 1, leaves: .1, twigs: .1, furnishings: { ...empty(), pillow: .11 } }]; },
    w => { w.abandonedNests = [{ ...nestStructure(), x: 1, y: 1, leaves: .1, twigs: .1, furnishings: { pillow: 0 } }]; },
    w => { delete w.character.nestTask; },
    w => { w.character.nestTask = 'levelUp'; },
    w => { w.character.nestTask = null; },
    w => { w.character.intent = 'explore'; },
    w => { w.character.action = 'rest'; },
    w => { w.character.carrying = 'leaf'; },
    w => { w.character.materialKind = 'leaf'; },
    w => { w.character.inspectKind = 'nest'; },
    w => { w.character.target = { x: 13, y: 9 }; },
    w => { w.character.lastNestWorkTick = w.tick + 1; },
    w => { delete w.character.lastNestWorkTick; },
    w => { w.stats.nestFurnishings = -1; },
    w => { delete w.stats.nestTendings; },
  ];
  for (const mutate of invalid) {
    const world = furnished(); mutate(world);
    const store = memoryStorage({ primary: 'preserve', backup: 'backup' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, store).ok, false, String(mutate));
    assert.equal(store.primary, 'preserve'); assert.equal(store.backup, 'backup');
  }
  const sparse = furnished();
  sparse.abandonedNests = [{ ...nestStructure(), x: 1, y: 1, leaves: .1, twigs: .1 }];
  const before = JSON.stringify(sparse); roundTrip(sparse);
  assert.equal(JSON.stringify(sparse), before, '旧居の未整備状態は読込時に書き換えない');
});

test('作業へ歩く途中・各作業の途中・完了境界から全状態を一致して再開する（CHECK-87）', () => {
  for (const task of FURNISHING_TASKS) for (const actionTicks of [0, 11, 23]) {
    const world = furnished(); world.character.nestTask = task; world.character.actionTicks = actionTicks;
    world.character.lastNestWorkTick = world.tick - actionTicks;
    if (task === 'decor') Object.assign(world.nest.furnishings, { pillow: .24, mat: .2, frame: .32, order: .6 });
    if (task === 'roof') world.nest.furnishings.frame = .32;
    if (task === 'reclaim') world.nest.furnishings.order = .1;
    const initial = structuredClone(world.nest.furnishings);
    const restarted = roundTrip(world);
    stepWorld(world, 24 - actionTicks); stepWorld(restarted, 24 - actionTicks);
    assert.deepEqual(restarted, world, `${task}/${actionTicks}`);
    const counted = ['pillow', 'mat', 'frame', 'decor', 'roof'].includes(task) ? 'nestFurnishings' : 'nestTendings';
    assert.equal(world.stats[counted], 1, `${task}/${actionTicks}は実完了を1回だけ記録`);
    if (task === 'reclaim') assert.ok(world.nest.furnishings.decor < initial.decor);
    else {
      const field = task === 'fluff' ? 'loft' : task === 'align' ? 'order' : task;
      assert.ok(world.nest.furnishings[field] > initial[field], `${task}の実状態が変わる`);
    }
    roundTrip(world);
    stepWorld(world, 40); stepWorld(restarted, 40);
    assert.deepEqual(restarted, world, `${task}/${actionTicks}の完了後`);
  }
  const walking = furnished();
  Object.assign(walking.character, { x: 12, y: 9, previousX: 12, previousY: 9, action: 'walk',
    path: [{ x: 13, y: 9 }, { x: 14, y: 9 }] });
  const restarted = roundTrip(walking);
  stepWorld(walking, 60); stepWorld(restarted, 60);
  assert.deepEqual(restarted, walking); roundTrip(walking);
});
