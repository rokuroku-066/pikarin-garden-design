import { neutralHeritage } from '../../src/simulation/heritage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { leaveDeadwood, updateDeadwood } from '../../src/simulation/deadwood.js';
import { updateNestComfort } from '../../src/simulation/homes.js';
import { stepCharacter } from '../../src/character/behavior.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { validateWorld } from '../../src/persistence/storage.js';

test('倒木から実際に地面へ戻った小枝だけを採り、運んで寝床を補修する', () => {
  const world = createWorld({ seed: '倒木だけの材料循環', season: 'spring' });
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', shore: false,
    moisture: 0.8, fertility: 0.5, shade: 0, wear: 0, grass: 0.5,
    puddle: 0, footprints: 0, twigs: 0 });
  world.trees = []; world.seeds = []; world.flowers = []; world.bushes = []; world.deadwood = [];
  world.tick = 600; world.weather = 'sunny';
  Object.assign(world.nest, { x: 10, y: 10, leaves: 1, twigs: 0, repairs: 0 });
  updateNestComfort(world);
  Object.assign(world.character, { x: 10, y: 10, previousX: 10, previousY: 10,
    energy: 90, hunger: 15, light: 90, action: 'explore', intent: 'explore',
    target: null, path: [], memory: [], experiences: [], carrying: null, carryingFrom: null,
    materialKind: null, inspectKind: null, lastLeisureTick: 600, lastBuildTick: 0,
    actionTicks: 0, wetness: 0, moveCooldown: 0 });
  const wood = { heritage: neutralHeritage(), id: 100, x: 11, y: 10, shape: 1234, growth: 1 };
  world.nextTreeId = 101;
  leaveDeadwood(world, wood);
  const latentOnly = structuredClone(world);
  latentOnly.tick++;
  stepCharacter(latentOnly);
  assert.notEqual(latentOnly.character.intent, 'gather', '残っている倒木そのものは拾えない');
  assert.equal(latentOnly.stats.materialsGathered, 0);
  const source = tileAt(world, wood.x, wood.y);
  // 自然経過の頻度試験ではなく、風化と生活の接続を分けて確かめる制御条件。
  let weatheringUpdates = 0;
  while (source.twigs < 0.17 && weatheringUpdates < 2000) {
    updateDeadwood(world, { temperature: 25 });
    weatheringUpdates++;
  }
  assert.ok(source.twigs >= 0.17 && world.deadwood.length === 1);
  const available = source.twigs, remaining = world.deadwood[0].remaining;
  assert.deepEqual(validateWorld(world), { ok: true });
  let carried = false;
  for (let ticks = 0; ticks < 160 && world.stats.nestBuilds === 0; ticks++) {
    world.tick++;
    stepCharacter(world);
    if (world.character.carrying === 'twig') {
      carried = true;
      assert.deepEqual(world.character.carryingFrom, { x: 11, y: 10 });
      assert.equal(world.nest.twigs, 0, '到着と作業完了までは寝床へ加えない');
    }
  }
  assert.ok(carried);
  assert.equal(world.stats.materialsGathered, 1);
  assert.equal(world.stats.nestBuilds, 1);
  assert.equal(world.nest.repairs, 1);
  assert.ok(Math.abs(source.twigs - (available - 0.16)) < 1e-12);
  assert.ok(Math.abs(world.nest.twigs - 0.16) < 1e-12);
  assert.equal(world.deadwood[0].remaining, remaining);
  assert.ok(Math.abs(source.twigs + world.nest.twigs + 0.45 * remaining - 0.45) < 1e-11,
    '地面・寝床・残木を合わせて元の有限量が保たれる');
  assert.equal(world.character.carrying, null);
  assert.deepEqual(validateWorld(world), { ok: true });
});
