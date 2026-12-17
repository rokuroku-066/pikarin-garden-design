import test from 'node:test';
import assert from 'node:assert/strict';
import { NEST_MATERIAL_CAPACITY } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { saveWorld, loadWorld, validateWorld, SAVE_KEY } from '../../src/persistence/storage.js';
import { memoryStorage } from '../support/memory-storage.js';

test('花・雨・寝床・寄り道の壊れた保存を拒否し、正常データを守る', () => {
  for (const mutate of [
    w => { w.config.season = 'unknown'; },
    w => { delete w.flowers; },
    w => { w.flowers[0].phase = 'unknown'; },
    w => { w.flowers[0].progress = 1.1; },
    w => { w.flowers[0].vitality = -1; },
    w => { w.flowers.push({ ...w.flowers[0] }); },
    w => { w.flowers[0].id = w.nextFlowerId; },
    w => { w.tiles[0].puddle = -1; },
    w => { delete w.tiles[0].footprints; },
    w => { w.tiles[0].litter = NaN; },
    w => { w.nest.leaves = NEST_MATERIAL_CAPACITY + 0.1; },
    w => { w.nest.repairs = 0.5; },
    w => { w.character.materialKind = 'stone'; },
    w => { w.character.inspectKind = 'butterfly'; },
    w => { w.character.lastLeisureTick = w.tick + 1; },
    w => { w.character.wetness = 2; },
    w => { delete w.stats.nestBuilds; },
  ]) {
    const world = createWorld({ seed: '追加状態の保存検査' });
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const raw = storage.getItem(SAVE_KEY);
    mutate(world);
    assert.equal(validateWorld(world).ok, false, String(mutate));
    assert.equal(saveWorld(world, storage).ok, false, String(mutate));
    assert.equal(storage.getItem(SAVE_KEY), raw);
  }
});

test('材料運搬・補修・寄り道・水滴振払の途中再開が通し実行と一致する', () => {
  for (const intent of ['gather', 'build', 'inspect', 'shake']) {
    const world = createWorld({ seed: '途中再開', season: 'autumn' });
    world.tick = 601;
    Object.assign(world.character, { action: intent, intent, target: { x: world.nest.x, y: world.nest.y },
      path: [], actionTicks: 5, materialKind: intent === 'gather' ? 'twig' : intent === 'build' ? 'leaf' : null,
      carrying: intent === 'build' ? 'leaf' : null, inspectKind: intent === 'inspect' ? 'nest' : null,
      wetness: 0.7, hunger: 25, energy: 80, light: 75 });
    world.tiles[world.nest.y * world.width + world.nest.x].twigs = 0.5;
    const storage = memoryStorage();
    assert.equal(saveWorld(world, storage).ok, true);
    const resumed = loadWorld(storage).world;
    stepWorld(world, 240);
    stepWorld(resumed, 240);
    assert.deepEqual(resumed, world, intent);
    assert.deepEqual(validateWorld(resumed), { ok: true });
  }
});
