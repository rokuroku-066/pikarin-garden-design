import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { updateNestComfort } from '../../src/simulation/ecology.js';
import { loadWorld, saveWorld, validateWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

// 地形・在庫・採取中の姿勢は制御条件。その後の採取・運搬・返却は実際の固定tickで進める。
function gathering(kind = 'leaf') {
  const world = createWorld({ seed: '足元へ戻す材料の保存', season: 'spring' });
  const plant = structuredClone(world.trees[0]);
  world.tick = 601; world.weather = 'sunny';
  world.trees = []; world.flowers = []; world.bushes = []; world.seeds = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.5, shade: 0, grass: 0.5, puddle: 0, footprints: 0,
    litter: 0, twigs: 0, fertility: 0.3 });
  Object.assign(world.nest, { x: 10, y: 10, dampExposure: 0.71,
    leaves: kind === 'leaf' ? 0 : 1, twigs: kind === 'twig' ? 0 : 1, repairs: 0 });
  world.abandonedNests = [{ x: 2, y: 2, leaves: 0.25, twigs: 0.43 }];
  world.stats.nestMoves = 1;
  const field = kind === 'leaf' ? 'litter' : 'twigs';
  if (kind !== 'leaf') {
    tileAt(world, 12, 10)[field] = 0.48;
    tileAt(world, 11, 10)[field] = 0.9;
  }
  Object.assign(world.character, { x: 12, y: 10, previousX: 12, previousY: 10,
    action: 'gather', intent: 'gather', target: { x: 12, y: 10 }, path: [],
    actionTicks: 11, moveCooldown: 0, hunger: 15, energy: 90, light: 90, wetness: 0,
    carrying: null, carryingFrom: null, materialKind: kind, inspectKind: null,
    memory: [], experiences: [], lastDecisionTick: 601, lastLeisureTick: 601, lastBuildTick: 601 });
  if (kind === 'leaf') {
    Object.assign(plant, { x: 13, y: 10, vitality: 1 });
    world.trees = [plant];
    world.character.gatherSource = 'tree';
    world.character.gatherTarget = { id: plant.id, x: 13, y: 10 };
  }
  updateNestComfort(world);
  assert.deepEqual(validateWorld(world), { ok: true });
  return world;
}

function advanceScenario(world, from, to) {
  for (let index = from + 1; index <= to; index++) {
    if (index === 3) {
      // 運搬先の変更に依存せず、実際に到達した足元を満杯近くにする制御条件。
      const c = world.character, field = c.carrying === 'leaf' ? 'litter' : 'twigs';
      if (c.carrying !== 'leaf') tileAt(world, c.x, c.y)[field] = 0.9;
      c.hunger = 60;
    }
    stepWorld(world);
  }
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('実採取前・運搬中・返却直前直後の保存再開は連続実行と一致し、材料を二重に返さない', () => {
  for (const kind of ['leaf', 'twig']) {
    const initial = gathering(kind), control = structuredClone(initial), field = kind === 'leaf' ? 'litter' : 'twigs';
    advanceScenario(control, 0, 2);
    const foot = tileAt(control, control.character.x, control.character.y), beforeReturn = structuredClone(control.tiles);
    assert.notEqual(foot, tileAt(control, 12, 10), '採取元から実際に歩いた先で返す');
    advanceScenario(control, 2, 3);
    assert.equal(foot[field], kind === 'leaf' ? 0 : 1);
    assert.ok(Math.abs(foot.fertility - (kind === 'leaf' ? 0.3096 : 0.3036)) < 1e-12);
    assert.ok(Math.abs(tileAt(control, 12, 10)[field] - (kind === 'leaf' ? 0 : 0.32)) < 1e-12);
    for (const [index, tile] of control.tiles.entries()) if (tile !== foot) assert.deepEqual(tile, beforeReturn[index]);
    assert.equal(control.stats.materialsGathered, 1); assert.equal(control.stats.nestBuilds, 0);
    assert.equal(control.character.carrying, null);
    assert.equal(control.character.carryingFrom, null); assert.equal(control.character.materialKind, null);
    const returned = structuredClone(foot);
    advanceScenario(control, 3, 4);
    assert.equal(foot[field], returned[field]); assert.equal(foot.fertility, returned.fertility);
    advanceScenario(control, 4, 120);
    for (const checkpoint of [0, 1, 2, 3]) {
      const world = structuredClone(initial);
      advanceScenario(world, 0, checkpoint);
      const continued = resume(world);
      advanceScenario(continued, checkpoint, 120);
      assert.deepEqual(continued, control, `${kind}: ${checkpoint}tickで保存再開`);
      assert.deepEqual(validateWorld(continued), { ok: true });
    }
  }
});
