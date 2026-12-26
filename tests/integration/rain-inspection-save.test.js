import { flowerTraits, nestStructure } from '../support/garden-traits.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';

import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

// 雨宿りと花の位置だけを整えた制御世界。以後は環境更新を含む実tickで進める。
function sheltered(climate = 'mild', elapsed = 79) {
  const world = createWorld({ seed: `rain-inspection-save-${climate}`, climate, season: 'spring' });
  world.tick = 600; world.weather = 'rain';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: 0.5, moisture: 0.6, fertility: 0.6, shade: 0, wear: 0, visits: 0,
    puddle: 0.2, footprints: 0, twigs: 0 });
  world.trees = [{ x: 10, y: 10 }, { x: 12, y: 11 }, { x: 13, y: 9 }]
    .map((point, id) => ({ ...point, id, growth: 1, vitality: 1, exhaustion: 0, fruit: 3, shape: id + 1 }));
  world.nextTreeId = 8;
  world.deadwood = [
    { id: 7, x: 5, y: 5, shape: 0xffffffff, growth: 0.8, remaining: 0.4 },
    { id: 3, x: 5, y: 5, shape: 0, growth: 0.2, remaining: 0.9 },
  ];
  world.bushes = []; world.seeds = [];
  world.flowers = [{ ...flowerTraits(), id: 0, x: 13, y: 10, kind: 0, phase: 'bloom',
    progress: 0.4, vitality: 1, reserve: 0.65 }];
  world.nextFlowerId = 1;
  Object.assign(world.nest, { x: 4, y: 4, leaves: 0.8, twigs: 0.7, comfort: 0.6, dampExposure: 0.41 });
  world.abandonedNests = [{ ...nestStructure(), x: 6, y: 4, leaves: 0.3, twigs: 0.2 }];
  world.stats.nestMoves = 1;
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10, facing: 'front',
    action: 'shelter', intent: 'shelter', target: { x: 10, y: 10 }, path: [], actionTicks: elapsed,
    lastLeisureTick: 0, lastBuildTick: 600, lastDecisionTick: 600 - elapsed, moveCooldown: 0,
    hunger: 15, energy: 90, light: 90, wetness: 0.1, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, memory: [], experiences: [] });
  updateShade(world);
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

test('休息80/160直前から実歩行・到着・20tick完了をまたぐ保存再開が全状態一致する', () => {
  for (const elapsed of [79, 159]) {
    const initial = sheltered('mild', elapsed), world = structuredClone(initial);
    const checkpoints = new Map([['rest', { offset: 0, world: structuredClone(world) }]]);
    for (let offset = 1; offset <= 50; offset++) {
      stepWorld(world);
      const c = world.character;
      const stage = c.intent === 'inspect'
        ? c.action === 'walk' ? (c.x === 10 && c.y === 10 ? 'planned' : 'walking')
          : c.actionTicks === 0 ? 'arrived' : c.actionTicks === 7 ? 'observing'
            : c.actionTicks === 19 ? 'finishing' : null
        : world.stats.inspections === initial.stats.inspections + 1 ? 'completed' : null;
      if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
      if (stage === 'completed') break;
    }
    assert.deepEqual([...checkpoints.keys()], ['rest', 'planned', 'walking', 'arrived', 'observing', 'finishing', 'completed']);
    const continuous = structuredClone(initial); stepWorld(continuous, 80);
    assert.equal(continuous.stats.inspections, initial.stats.inspections + 1);
    assert.ok(continuous.stats.steps > initial.stats.steps);
    assert.ok(continuous.character.wetness > initial.character.wetness);
    assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '実環境更新も保存再開へ含める');
    for (const [stage, checkpoint] of checkpoints) {
      const continued = resume(checkpoint.world);
      stepWorld(continued, 80 - checkpoint.offset);
      assert.deepEqual(continued, continuous, `${elapsed + 1}/${stage}: 世界・経路・乱数・一度だけの完了`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});

test('雨の観察中断の直前・直後を保存しても再開で完了や再選択を重複しない', () => {
  for (const [label, change] of [
    ['濡れの境界', world => { world.character.wetness = 0.849; }],
    ['対象の消失', world => { world.flowers = []; }],
    ['木陰の消失', world => { world.trees = []; updateShade(world); }],
  ]) {
    const world = sheltered(); stepWorld(world);
    assert.equal(world.character.intent, 'inspect');
    for (let tick = 0; tick < 20 && world.character.path.length; tick++) stepWorld(world);
    assert.equal(world.character.action, 'inspect');
    change(world);
    const before = resume(world), initialInspections = world.stats.inspections;
    stepWorld(world); stepWorld(before);
    assert.notEqual(world.character.intent, 'inspect', label);
    assert.equal(world.stats.inspections, initialInspections, label);
    assert.deepEqual(before, world, `${label}: 中断直前から一致`);
    const after = resume(world);
    stepWorld(world, 50); stepWorld(after, 50);
    assert.deepEqual(after, world, `${label}: 中断直後から一致`);
    assert.equal(after.stats.inspections, initialInspections, '未完了の観察は集計しない');
    assert.deepEqual(validateWorld(after), { ok: true });
  }
});
