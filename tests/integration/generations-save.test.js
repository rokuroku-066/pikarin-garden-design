import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { initializeTreeStructure } from '../../src/simulation/tree-structure.js';
import { neutralHeritage, materialProfile } from '../../src/simulation/heritage.js';
import { updateEnvironment } from '../../src/simulation/environment.js';
import { completeWoodcutting } from '../../src/character/woodcutting.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY, BACKUP_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from './memory-storage.js';
import { withoutGenerations, withNeutralGenerations } from '../support/generation-fixtures.js';

function resume(world) {
  const store = memoryStorage();
  assert.deepEqual(saveWorld(world, store), { ok: true });
  const loaded = loadWorld(store);
  assert.equal(loaded.migratedFrom, undefined);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

function controlled() {
  const world = createWorld({ seed: '世代継承の工程保存', richness: 'balanced' });
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = []; world.deadwood = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false, grass: .8,
    moisture: .5, fertility: .4, shade: 0, wear: 0, visits: 0, puddle: 0, footprints: 0, litter: 0, twigs: 0 });
  Object.assign(world.nest, { x: 14, y: 10, leaves: .2, twigs: .2, repairs: 0, dampExposure: 0 });
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [], actionTicks: 7, moveCooldown: 0,
    hunger: 10, energy: 90, light: 90, wetness: 0, carrying: null, carryingFrom: null,
    fruitHeritage: null, carriedTraits: null, materialKind: 'twig', inspectKind: null, inspectFlowerId: null,
    lastDecisionTick: 601, lastBuildTick: 601, lastLeisureTick: 601, memory: [], experiences: [] });
  Object.assign(tileAt(world, 12, 10), { litter: 0, twigs: .48,
    materialTraits: { leafWidth: .9, branchSpread: .1 } });
  updateNestComfort(world);
  return world;
}

test('旧35の全既存状態と原文を保持し、未知の家系・補修方向だけを中立へ補う（CHECK-84）', () => {
  for (const carrying of [null, 'fruit', 'leaf', 'twig']) {
    const previous = createWorld({ seed: `旧35の形質${carrying}` });
    previous.simulationVersion = 35;
    previous.character.carrying = carrying;
    previous.character.carryingFrom = carrying ? { ...previous.nest } : null;
    // 新版と同名の旧未知値は信頼しない。その他の未知項目と旧値は完全に保持する。
    for (const entity of [...previous.trees, ...previous.flowers, ...previous.bushes]) entity.heritage = { unknown: '旧追加項目' };
    previous.nest.architecture = { generation: 999, unknown: true };
    previous.character.fruitHeritage = ['旧未知値']; previous.character.carriedTraits = ['旧未知値'];
    previous.extra = { retained: ['source', 35] };
    const raw = JSON.stringify(previous, null, 1), expected = withNeutralGenerations(previous);
    expected.simulationVersion = SIMULATION_VERSION;
    for (const source of ['primary', 'backup']) {
      const store = memoryStorage(source === 'primary' ? { [SAVE_KEY]: raw } : { [SAVE_KEY]: '{broken', [BACKUP_KEY]: raw });
      const loaded = loadWorld(store);
      assert.equal(loaded.source, source); assert.equal(loaded.migratedFrom, 35);
      assert.deepEqual(loaded.world, expected);
      const projected = withoutGenerations(loaded.world); projected.simulationVersion = 35;
      assert.deepEqual(projected, withoutGenerations(previous));
      assert.equal(store.getItem(source === 'primary' ? SAVE_KEY : BACKUP_KEY), raw);
      assert.deepEqual(saveWorld(loaded.world, store), { ok: true });
      assert.equal(store.getItem(BACKUP_KEY), raw);
      assert.deepEqual(loadWorld(store).world, expected);
      assert.ok(expected.trees.every(t => t.heritage.family === 0 && t.heritage.generation === 0));
      assert.deepEqual(expected.nest.architecture.rim, [0, 0, 0, 0]);
    }
  }
});

test('系統・材料・四辺・輸送形質の破損を拒否し、欠落した主寝床や輸送項目を再抽選しない（CHECK-84）', () => {
  const malformed = [
    w => { w.trees[0].heritage.leafWidth = 1.01; },
    w => { w.flowers[0].heritage.generation = -.1; },
    w => { w.bushes[0].heritage.family = 4294967296; },
    w => { delete w.trees[0].heritage.height; },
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
    const store = memoryStorage({ [SAVE_KEY]: 'preserve' });
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, store).ok, false, String(mutate));
    assert.equal(store.getItem(SAVE_KEY), 'preserve');
  }
  const world = createWorld({ seed: '中立形の無指定' });
  delete world.trees[0].heritage; delete world.tiles[0].materialTraits;
  const before = JSON.stringify(world); resume(world);
  assert.equal(JSON.stringify(world), before, '無指定は保存形を変えず中立として保持');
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

test('旧35の植物と在庫の未知項目を供給元の形質と混同せず、実供給・伐採・回収へ中立値を渡す（CHECK-84）', () => {
  const previous = controlled(); previous.simulationVersion = 35;
  const unknown = { ...neutralHeritage(), family: 999, leafWidth: 1, branchSpread: 1 };
  previous.trees = [
    { id: 0, x: 15, y: 10, fruit: 0 },
    { id: 1, x: 12, y: 8, fruit: 2 },
    { id: 2, x: 12, y: 12, fruit: 2 },
  ].map(tree => {
    const plant = { ...tree, growth: 1, vitality: 1, exhaustion: .1, shape: tree.id + 1,
      materialTraits: { leafWidth: 1, branchSpread: 1 } };
    initializeTreeStructure(plant); return plant;
  });
  previous.nextTreeId = 3;
  tileAt(previous, 12, 10).heritage = structuredClone(unknown);
  previous.abandonedNests = [{ x: 20, y: 20, leaves: .32, twigs: .32, heritage: structuredClone(unknown) }];
  const raw = JSON.stringify(previous), storage = memoryStorage({ [SAVE_KEY]: raw });
  const migrated = loadWorld(storage).world;
  assert.ok(migrated);
  assert.deepEqual(migrated.trees[0].heritage, neutralHeritage());
  assert.deepEqual(migrated.trees[0].materialTraits, previous.trees[0].materialTraits, '未知追加情報の原値は保持する');
  assert.deepEqual(tileAt(migrated, 12, 10).heritage, unknown);
  assert.deepEqual(migrated.abandonedNests[0].heritage, unknown);
  assert.equal(storage.getItem(SAVE_KEY), raw);

  const ground = structuredClone(migrated); updateEnvironment(ground);
  assert.equal(tileAt(ground, 15, 10).litter, 0);
  assert.ok(tileAt(ground, 15, 10).twigs > 0);
  assert.deepEqual(materialProfile(tileAt(ground, 15, 10)), { leafWidth: .5, branchSpread: .5 });

  const cutting = structuredClone(migrated);
  Object.assign(cutting.character, { action: 'chop', intent: 'chop', materialKind: 'twig',
    target: { x: 12, y: 10 }, cutTarget: { id: 0, x: 15, y: 10 }, path: [] });
  assert.equal(completeWoodcutting(cutting), true);
  assert.deepEqual(cutting.character.carriedTraits, { leafWidth: .5, branchSpread: .5 });
  assert.deepEqual(cutting.deadwood[0].heritage, neutralHeritage());
  assert.deepEqual(materialProfile(tileAt(cutting, 15, 10)), { leafWidth: .5, branchSpread: .5 });

  for (const source of ['ground', 'abandonedNest']) {
    const gathering = structuredClone(migrated), point = source === 'ground' ? { x: 12, y: 10 } : { x: 20, y: 20 };
    Object.assign(gathering.character, point, { previousX: point.x, previousY: point.y,
      action: 'gather', intent: 'gather', target: point, materialKind: source === 'ground' ? 'twig' : 'leaf',
      gatherSource: source === 'ground' ? null : source, actionTicks: 11 });
    stepWorld(gathering);
    assert.equal(gathering.character.carrying, source === 'ground' ? 'twig' : 'leaf');
    assert.deepEqual(gathering.character.carriedTraits, { leafWidth: .5, branchSpread: .5 });
  }
  // 省略を中立と解釈する場合も、在庫にあった未知のheritageを代用品にしない。
  assert.deepEqual(materialProfile({ heritage: unknown }), { leafWidth: .5, branchSpread: .5 });
  assert.deepEqual(materialProfile({ materialTraits: { leafWidth: .2, branchSpread: .3, heritage: unknown } }),
    { leafWidth: .2, branchSpread: .3 });
});
