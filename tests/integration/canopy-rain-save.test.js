import { nestStructure } from '../support/garden-traits.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function garden(weather = 'sunny') {
  const world = createWorld({ seed: '樹冠の雨と保存再開', climate: 'wet', season: 'spring' });
  world.tick = 601; world.weather = weather;
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: .7, fertility: .6, grass: .6, wear: 0, visits: 0, puddle: .4,
    footprints: 0, twigs: 0 });
  world.trees = [
    { id: 0, x: 14, y: 10, shape: 5, growth: .9, fruit: 0, vitality: .9, exhaustion: .2 },
    { id: 1, x: 12, y: 8, shape: 8, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
    { id: 2, x: 12, y: 12, shape: 9, growth: 1, fruit: 4, vitality: 1, exhaustion: .1 },
  ];
  world.nextTreeId = 8;
  world.flowers = []; world.bushes = []; world.seeds = [];
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 3, growth: .8, remaining: .4 }];
  Object.assign(world.nest, { x: 10, y: 10, leaves: 2.4, twigs: 0, repairs: 9, dampExposure: .12 });
  world.abandonedNests = [{ ...nestStructure(), x: 27, y: 20, leaves: 2.1, twigs: 2.3 }];
  Object.assign(world.stats, { nestMoves: 3, treesFelled: 4 });
  Object.assign(world.character, { x: 8, y: 10, previousX: 8, previousY: 10,
    action: 'walk', intent: 'sleep', target: { x: 10, y: 10 },
    path: [{ x: 9, y: 10 }, { x: 10, y: 10 }], actionTicks: 5,
    hunger: 15, energy: 20, light: 90, wetness: .2, moveCooldown: 0,
    carrying: null, carryingFrom: null, materialKind: null, gatherSource: null, cutTarget: null,
    inspectKind: null, inspectFlowerId: null, memory: [], lastLeisureTick: world.tick, lastBuildTick: 0,
    experiences: [{ kind: 'sunbathe', x: 9, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateShade(world); updateNestComfort(world);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function cutting() {
  const world = garden(), c = world.character;
  Object.assign(c, { x: 11, y: 10, previousX: 11, previousY: 10,
    action: 'chop', intent: 'chop', target: { x: 11, y: 10 }, path: [],
    facing: 'right', actionTicks: 47, energy: 90, materialKind: 'twig',
    cutTarget: { id: 0, x: 14, y: 10 }, lastBuildTick: world.tick });
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('樹冠下に雨が溜まる途中と晴天で乾く途中は保存再開しても全状態が一致する（CHECK-55）', () => {
  for (const weather of ['rain', 'sunny']) {
    const initial = garden(weather);
    const root = tileAt(initial, 14, 10);
    assert.ok(root.shade > .25);
    // 深い水たまりでは根からの排水と土への浸透が勝つため、降り始めは浅くする。
    if (weather === 'rain') root.puddle = .02;
    const before = root.puddle, control = structuredClone(initial);
    stepWorld(control, 180); // tick800の天候抽選前まで、同じ雨/晴れを実更新する。
    const after = tileAt(control, 14, 10).puddle;
    assert.ok(weather === 'rain' ? after > before : after < before);
    for (const checkpoint of [19, 87]) {
      const world = structuredClone(initial); stepWorld(world, checkpoint);
      const continued = resume(world); stepWorld(continued, 180 - checkpoint);
      assert.deepEqual(continued, control, `${weather}/${checkpoint}: 水・木陰・生活・乱数の一致`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('3セル伐採前後・枝の運搬・寝床への組込みをまたぐ再開は樹冠と材料を重複処理しない（CHECK-52/55）', () => {
  const initial = cutting(), control = structuredClone(initial);
  const beforeShade = tileAt(initial, 14, 10).shade;
  stepWorld(control);
  assert.equal(control.stats.treesFelled, initial.stats.treesFelled + 1);
  assert.equal(control.character.carrying, 'twig');
  assert.equal(control.trees.some(tree => tree.id === 0), false);
  assert.ok(tileAt(control, 14, 10).shade < beforeShade);
  stepWorld(control, 179);
  assert.equal(control.stats.nestBuilds, initial.stats.nestBuilds + 1);
  for (const checkpoint of [0, 1, 20, 40]) {
    const world = structuredClone(initial); stepWorld(world, checkpoint);
    const continued = resume(world); stepWorld(continued, 180 - checkpoint);
    assert.deepEqual(continued, control, `伐採前から${checkpoint}tick後の再開`);
    assert.deepEqual(validateWorld(continued), { ok: true });
  }
});
