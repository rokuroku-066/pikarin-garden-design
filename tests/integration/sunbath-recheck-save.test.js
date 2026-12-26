import { flowerTraits, nestStructure } from '../support/garden-traits.js';
import { initializeFixtureBranches } from '../support/tree-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { updateShade } from '../../src/simulation/environment.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { sunbathPose } from '../../src/character/sunbath-pose.js';
import { validateWorld } from '../../src/persistence/storage.js';
import { memoryStorage, loadWorld, saveWorld } from '../support/memory-storage.js';

function garden() {
  const world = createWorld({ seed: '陰になった日光浴の保存再開', season: 'spring' });
  world.tick = 601; world.weather = 'sunny';
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    grass: .6, moisture: .7, fertility: .7, wear: 0, visits: 0, puddle: 0,
    footprints: 0, twigs: 0 });
  // 陰を手動で維持せず、以後の環境更新でも実在する3本が足元を覆う条件。
  world.trees = [[10, 10], [9, 10], [10, 9]].map(([x, y], id) => ({ id, x, y,
    shape: id * 111, growth: 1, vitality: 1, exhaustion: .05, fruit: 1 }));
  world.nextTreeId = 8;
  world.deadwood = [{ id: 7, x: 5, y: 5, shape: 0xffffffff, growth: .8, remaining: .4 },
    { id: 6, x: 5, y: 5, shape: 0, growth: .2, remaining: .9 }];
  world.flowers = [{ ...flowerTraits(), id: 0, x: 4, y: 5, kind: 1, phase: 'bud', progress: .4, vitality: 1, reserve: .8 }];
  world.nextFlowerId = 1; world.bushes = []; world.seeds = [];
  Object.assign(world.nest, { x: 16, y: 12, leaves: 1.8, twigs: 2.4, comfort: .95, repairs: 19, dampExposure: .41 });
  world.abandonedNests = [{ ...nestStructure(), x: 6, y: 4, leaves: 1.7, twigs: 2.2 }];
  Object.assign(world.stats, { nestMoves: 2, nestBuilds: 26, inspections: 11 });
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    facing: 'front', action: 'sunbathe', intent: 'sunbathe', target: { x: 10, y: 10 },
    path: [], actionTicks: 18, moveCooldown: 0, lastDecisionTick: 560,
    hunger: 10, energy: 90, light: 40, wetness: .2, carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, inspectFlowerId: null, memory: [],
    experiences: [{ kind: 'sunbathe', x: 10, y: 10, strength: .4, successes: 2, lastUsed: 580, announced: false }],
    sunbathGain: 8.2, sunbathRecorded: true });
  updateShade(world);
  assert.equal(tileAt(world, 10, 10).shade, 1); assert.equal(sunbathPose(world), null);
  initializeFixtureBranches(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  assert.deepEqual(sunbathPose(loaded.world), sunbathPose(world));
  return loaded.world;
}

test('再選択直前・新計画・実歩行・到着・受光・学習の途中再開が、環境更新を含む連続進行と一致する', () => {
  const initial = garden(), world = structuredClone(initial), checkpoints = new Map();
  checkpoints.set('before-check', { offset: 0, world: structuredClone(world) });
  for (let offset = 1; offset <= 90; offset++) {
    stepWorld(world);
    const c = world.character;
    const stage = offset === 1 ? 'at-19'
      : c.path.length ? world.stats.steps === initial.stats.steps ? 'planned' : 'walking'
        : c.action === 'sunbathe' && c.actionTicks === 0 ? 'arrived'
          : checkpoints.has('arrived') && c.actionTicks === 7 ? 'collecting'
            : checkpoints.has('arrived') && c.sunbathRecorded ? 'learned' : null;
    if (stage && !checkpoints.has(stage)) checkpoints.set(stage, { offset, world: structuredClone(world) });
    if (stage === 'learned') break;
  }
  assert.deepEqual([...checkpoints.keys()], ['before-check', 'at-19', 'planned', 'walking', 'arrived', 'collecting', 'learned']);
  const planned = checkpoints.get('planned').world, arrived = checkpoints.get('arrived').world;
  assert.ok(planned.character.path.length > 1); assert.equal(planned.character.sunbathGain, 0);
  assert.equal(planned.character.sunbathRecorded, false); assert.equal(planned.stats.steps, initial.stats.steps);
  assert.equal(arrived.stats.steps - initial.stats.steps, planned.character.path.length);
  assert.ok(sunbathPose(arrived)); assert.ok(checkpoints.get('collecting').world.character.light > arrived.character.light);
  assert.equal(checkpoints.get('learned').world.character.experiences.length, 2);
  const continuous = structuredClone(initial); stepWorld(continuous, 120);
  assert.ok(continuous.deadwood[0].remaining < initial.deadwood[0].remaining, '実際の環境更新も進んでいる');
  for (const [stage, checkpoint] of checkpoints) {
    const restored = resume(checkpoint.world);
    stepWorld(restored, 120 - checkpoint.offset);
    assert.deepEqual(restored, continuous, stage);
    assert.deepEqual(validateWorld(restored), { ok: true });
  }
});
