import { flowerTraits, nestStructure } from '../support/garden-traits.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function observing(side = 'west', walking = true, id = 7) {
  const world = createWorld({ seed: 'flower-view-save', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.5, moisture: 0.6, fertility: 0.6, shade: 0, wear: 0, visits: 0,
    puddle: 0.1, footprints: 0, twigs: 0 });
  world.trees = []; world.bushes = []; world.seeds = [];
  world.nextTreeId = 3;
  world.deadwood = [{ id: 2, x: 5, y: 5, shape: 0xffffffff, growth: 0.8, remaining: 0.4 },
    { id: 1, x: 5, y: 5, shape: 0, growth: 0.2, remaining: 0.9 }];
  Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.7, comfort: 0.6, dampExposure: 0.41 });
  world.abandonedNests = [{ ...nestStructure(), x: 6, y: 4, leaves: 0.3, twigs: 0.2 }];
  world.stats.nestMoves = 1;
  const target = side === 'west' ? { x: 12, y: 10 } : { x: 13, y: 11 };
  world.flowers = [{ ...flowerTraits(), id, x: 13, y: 10, kind: 0, phase: 'bloom', progress: 0.4, vitality: 1, reserve: 0.65 },
    { ...flowerTraits(), id: id === 7 ? 0 : 7, x: target.x, y: target.y + 1,
      kind: 1, phase: 'bud', progress: 0.2, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = 8;
  const start = side === 'west' ? { x: 10, y: 10 } : { x: 13, y: 13 };
  const position = walking ? start : target;
  Object.assign(world.character, position, { previousX: position.x, previousY: position.y,
    action: walking ? 'walk' : 'inspect', intent: 'inspect', inspectKind: 'flower', inspectFlowerId: id,
    target, path: walking ? [side === 'west' ? { x: 11, y: 10 } : { x: 13, y: 12 }, { ...target }] : [],
    actionTicks: walking ? 4 : 7, lastDecisionTick: world.tick - 10,
    lastLeisureTick: world.tick, lastBuildTick: world.tick, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0.1, carrying: null, carryingFrom: null,
    materialKind: null, memory: [], experiences: [] });
  initializeFixtureBranches(world);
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

test('null・消失ID・種期の現計画は保存でき、別の花へ替えず次tickで中断する', () => {
  const cases = [];
  for (const [label, change] of [
    ['未指定', world => { world.character.inspectFlowerId = null; }],
    ['対象消失', world => { world.flowers.shift(); }],
    ['種へ移行', world => { world.flowers[0].phase = 'seed'; }],
  ]) {
    const world = observing('west', false); change(world); cases.push([label, world]);
  }
  for (const [label, world] of cases) {
    const before = resume(world), inspections = world.stats.inspections;
    stepWorld(world); stepWorld(before);
    assert.deepEqual(before, world, label);
    assert.notEqual(world.character.intent, 'inspect', label);
    assert.equal(world.character.inspectFlowerId, null, label);
    assert.equal(world.stats.inspections, inspections, label);
    const after = resume(world);
    stepWorld(world, 40); stepWorld(after, 40);
    assert.deepEqual(after, world, `${label}: 中断後`);
    assert.equal(after.stats.inspections, inspections);
  }
});

test('新しい横3セルへの実歩行・到着・20tick観察は晴天/雨ともID0を保ち途中再開が一致する', () => {
  for (const weather of ['sunny', 'rain']) {
    const world = observing('west', false, 0);
    world.weather = weather;
    world.flowers = [world.flowers[0]];
    world.trees = [{ id: 0, x: 9, y: 11, shape: 1, growth: 1, vitality: 1, exhaustion: 0, fruit: 0 }];
    initializeFixtureBranches(world);
    updateShade(world);
    Object.assign(world.character, { x: 9, y: 10, previousX: 9, previousY: 10,
      action: weather === 'rain' ? 'shelter' : 'explore', intent: weather === 'rain' ? 'shelter' : 'explore',
      target: weather === 'rain' ? { x: 9, y: 10 } : null, path: [], actionTicks: weather === 'rain' ? 79 : 0,
      inspectKind: null, inspectFlowerId: null, lastLeisureTick: 0, lastDecisionTick: world.tick - 79 });
    const initial = structuredClone(world), checkpoints = new Map();
    for (let offset = 1; offset <= 60; offset++) {
      stepWorld(world);
      const c = world.character;
      if (c.intent === 'inspect') {
        assert.equal(c.inspectKind, 'flower'); assert.equal(c.inspectFlowerId, 0);
        assert.deepEqual(c.target, { x: 10, y: 10 });
      }
      const stage = c.intent === 'inspect'
        ? c.action === 'walk' ? 'planned' : c.actionTicks === 0 ? 'arrived'
          : c.actionTicks === 7 ? 'observing' : c.actionTicks === 19 ? 'finishing' : null
        : world.stats.inspections === initial.stats.inspections + 1 ? 'completed' : null;
      if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
      if (stage === 'completed') break;
    }
    assert.deepEqual([...checkpoints.keys()], ['planned', 'arrived', 'observing', 'finishing', 'completed'], weather);
    const continuous = structuredClone(initial); stepWorld(continuous, 80);
    assert.equal(continuous.stats.inspections, initial.stats.inspections + 1);
    for (const [stage, checkpoint] of checkpoints) {
      const continued = resume(checkpoint.world);
      stepWorld(continued, 80 - checkpoint.offset);
      assert.deepEqual(continued, continuous, `${weather}/${stage}`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('不整合な観察対象を拒否する', () => {
  for (const mutate of [
    world => { delete world.character.inspectFlowerId; },
    ...[-1, 0.5, 8, '0', false].map(value => world => { world.character.inspectFlowerId = value; }),
    world => { world.character.intent = 'explore'; },
    world => { world.character.inspectKind = 'water'; },
  ]) {
    const world = observing(), storage = memoryStorage();
    assert.deepEqual(saveWorld(world, storage), { ok: true });
    const raw = storage.primary; mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false); assert.equal(storage.primary, raw);
  }
});
