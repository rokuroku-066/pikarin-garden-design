import test from 'node:test';
import assert from 'node:assert/strict';
import { SIMULATION_VERSION } from '../../src/core/config.js';
import { baseHabitStyle } from '../../src/character/family-habits.js';
import { decodeBackup } from '../../src/persistence/backup.js';
import { SAVE_KEY, loadWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { memoryStorage } from '../support/memory-storage.js';

// 1号を見た3号と、自力で覚える2号が同じ食事で習得する。
function meal49() {
  const world = createWorld({ seed: '見よう見まね' });
  world.simulationVersion = 49;
  world.tick = 600;
  const [parent] = world.characters;
  world.characters.push(
    { ...structuredClone(parent), id: 2, origin: 'visitor' },
    { ...structuredClone(parent), id: 3, origin: 'birth', parents: [1, 2], generation: 1, ageTicks: world.tick },
  );
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  const tree = world.trees[0];
  for (const actor of world.characters) {
    actor.personality.practice.fruit = baseHabitStyle(world, actor, 'fruit').threshold - 1;
    Object.assign(actor.character, {
      intent: 'carry', action: 'eat', actionTicks: actor === parent ? 2 : 0, carrying: 'fruit',
      target: { x: world.nest.x, y: world.nest.y }, carryingFrom: { x: tree.x, y: tree.y },
      fruitHeritage: { ...tree.heritage },
    });
  }
  return stepWorld(world);
}

test('計算版49の練習途中と習得後のどちらから移行しても、体内光を補わず自力と親ゆずりの癖を保つ', async () => {
  const old = meal49();
  const [parent, , child] = old.characters;
  const seen = child.personality.familyHabits.fruit;
  assert.equal(seen.parentId, parent.id);
  assert.equal(seen.learnedTick, undefined);
  assert.notEqual(seen.double, baseHabitStyle(old, child, 'fruit').double);
  const { world } = await decodeBackup(new Blob([JSON.stringify({ world: old })]));
  assert.deepEqual(world, { ...old, simulationVersion: SIMULATION_VERSION });

  stepWorld(old, 2);
  stepWorld(world, 2);
  const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(old) }));
  assert.equal(loaded.source, 'primary', loaded.error);
  assert.deepEqual(loaded.world, { ...old, simulationVersion: SIMULATION_VERSION });
  assert.deepEqual(world, loaded.world);
  for (const actor of world.characters) assert.equal(actor.personality.habitMoments, undefined);
  const [, visitor, learner] = world.characters;
  assert.equal(visitor.personality.gesture.double, baseHabitStyle(world, visitor, 'fruit').double);
  assert.equal(learner.personality.gesture.double, seen.double);
  assert.equal(learner.personality.familyHabits.fruit.learnedTick, world.tick);
});
