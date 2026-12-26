import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { neutralHeritage } from '../../src/simulation/heritage.js';

import { updateNestComfort } from '../../src/simulation/homes.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function resume(world) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const loaded = loadWorld(store);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function controlled() {
  const world = createWorld({ seed: '世代継承の工程保存', richness: 'balanced' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .8,
    moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, twigs: 0 });
  Object.assign(world.nest, { x: 14, y: 10, leaves: .2, twigs: .2, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [], actionTicks: 7, moveCooldown: 0,
    hunger: 10, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    fruitHeritage: null, carriedTraits: null, materialKind: 'twig', inspectKind: null, inspectFlowerId: null,
    lastDecisionTick: 601, lastBuildTick: 601, lastLeisureTick: 601, memory: [], experiences: [] });
  Object.assign(tileAt(world, 12, 10), { twigs: .48,
    materialTraits: { leafWidth: .9, branchSpread: .1 } });
  updateNestComfort(world);
  return world;
}

test('系統・材料・四辺・輸送形質の破損を拒否し、欠落した主寝床や輸送項目を再抽選しない（CHECK-84）', () => {
  const malformed = [
    w => { w.trees[0].heritage.leafWidth = 1.01; },
    w => { w.flowers[0].heritage.generation = -.1; },
    w => { w.bushes[0].heritage.family = 4294967296; },
    w => { delete w.trees[0].heritage.height; },
    w => { delete w.trees[0].heritage; },
    w => { delete w.bushes[0].heritage; },
    w => { delete w.flowers[0].heritage; },
    w => { delete w.flowers[0].heritage.color; },
    w => { delete w.flowers[0].heritage.bloomTime; },
    w => { delete w.flowers[0].heritage.retention; },
    w => { delete w.flowers[0].pollination; },
    w => { delete w.tiles[0].materialTraits; },
    w => { delete w.nest.materialTraits; },
    w => { w.tiles[0].materialTraits.branchSpread = NaN; },
    w => { w.nest.materialTraits = null; },
    w => { w.nest.architecture.rim = [0, 0, 0]; },
    w => { w.nest.architecture.wet[0] = -1; },
    w => { w.nest.architecture.generation = Number.MAX_SAFE_INTEGER + 1; },
    w => { delete w.nest.architecture; },
    w => { delete w.character.fruitHeritage; },
    w => { delete w.character.carriedTraits; },
    w => { w.character.fruitHeritage = neutralHeritage(); },
    w => { w.character.carriedTraits = { leafWidth: .5, branchSpread: .5 }; },
  ];
  for (const mutate of malformed) {
    const world = createWorld({ seed: '世代破損', richness: 'lush' }); mutate(world);
    const store = memoryStorage({ primary: 'preserve' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, store).ok, false, String(mutate));
    assert.equal(store.primary, 'preserve');
  }
});

test('実材料の採取・運搬・補修・旧居回収を途中再開しても混合と組み方が一致する（CHECK-83/84）', () => {
  for (const kind of ['leaf', 'twig']) for (const abandoned of [false, true]) {
    const world = controlled(); world.character.materialKind = kind;
    world.nest.architecture.wet = [.8, .2, .1, .3];
    if (abandoned) {
      world.abandonedNests = [{ x: 12, y: 10, leaves: .48, twigs: .48,
        materialTraits: { leafWidth: .9, branchSpread: .1 }, architecture: structuredClone(world.nest.architecture) }];
      world.character.gatherSource = 'abandonedNest';
    } else if (kind === 'leaf') {
      const tree = { id: 0, x: 13, y: 10, growth: 1, vitality: 1, exhaustion: .1, shape: 123, fruit: 0,
        heritage: { ...neutralHeritage(), leafWidth: .9, branchSpread: .1 } };
      initializeTreeStructure(tree); world.trees = [tree];
      world.character.gatherSource = 'tree';
      world.character.gatherTarget = { id: 0, x: 13, y: 10 };
    }
    const snapshots = new Map([['採取中', structuredClone(world)]]);
    for (let i = 0; i < 110; i++) {
      stepWorld(world);
      const c = world.character;
      const stage = c.carrying === kind && c.path.length ? '運搬中'
        : c.intent === 'build' && c.actionTicks === 23 ? '補修直前'
          : world.stats.nestBuilds === 1 ? '補修後' : null;
      if (stage && !snapshots.has(stage)) snapshots.set(stage, structuredClone(world));
    }
    assert.deepEqual([...snapshots.keys()], ['採取中', '運搬中', '補修直前', '補修後']);
    assert.ok(kind === 'leaf' ? world.nest.materialTraits.leafWidth > .5 : world.nest.materialTraits.branchSpread < .5);
    assert.ok(world.nest.architecture.rim.some(v => v > 0));
    for (const [stage, saved] of snapshots) {
      const restored = resume(saved); stepWorld(restored, world.tick - restored.tick);
      assert.deepEqual(restored, world, `${kind}/${abandoned}/${stage}`);
    }
  }
});

test('親の実を運び食べた種の継承と、移転した寝床・旧居の形が再開後も一致する（CHECK-82/84）', () => {
  const fruit = controlled();
  const tree = { id: 0, x: 12, y: 10, shape: 123, growth: 1, vitality: 1, exhaustion: .1, fruit: 2,
    heritage: { family: 12345, generation: 4, leafWidth: .9, branchSpread: .1, height: .7, flowerCluster: .3 } };
  initializeTreeStructure(tree); fruit.trees = [tree]; fruit.nextTreeId = Math.max(fruit.nextTreeId, 1);
  Object.assign(fruit.character, { action: 'forage', intent: 'forage', materialKind: null, actionTicks: 11 });
  stepWorld(fruit);
  assert.deepEqual(fruit.character.fruitHeritage, tree.heritage);
  const restarted = resume(fruit), deadline = fruit.tick + 400;
  while (fruit.tick < deadline && fruit.stats.meals === 0) { stepWorld(fruit); stepWorld(restarted); }
  assert.equal(fruit.stats.meals, 1); assert.deepEqual(restarted, fruit);
  assert.equal(fruit.seeds.length, 1); assert.equal(fruit.seeds[0].heritage.family, 12345);
  assert.equal(fruit.seeds[0].heritage.generation, 5);

  const moved = controlled();
  Object.assign(moved.nest, { x: 10, y: 10, leaves: .6, twigs: .4, dampExposure: .8 });
  Object.assign(moved.nest.architecture, { generation: 3, rim: [.7, .1, .2, .3], weave: .8, aspect: .2 });
  tileAt(moved, 10, 10).puddle = 1;
  Object.assign(moved.character, { x: 14, y: 10, previousX: 14, previousY: 10, action: 'relocate', intent: 'relocate',
    target: { x: 14, y: 10 }, path: [], actionTicks: 31, materialKind: null });
  const continued = resume(moved); stepWorld(moved); stepWorld(continued);
  assert.deepEqual(continued, moved); assert.equal(moved.stats.nestMoves, 1);
  assert.equal(moved.nest.architecture.generation, 4);
  assert.equal(moved.abandonedNests[0].architecture.generation, 3);
  resume(moved);
});
