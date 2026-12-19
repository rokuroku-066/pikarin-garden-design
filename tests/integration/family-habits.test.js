import test from 'node:test';
import assert from 'node:assert/strict';
import { baseHabitStyle } from '../../src/character/family-habits.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { memoryStorage } from '../support/memory-storage.js';

// 親が先に実を持ち上げ、子が自分で覚えるまでの間に光に還る。
function familyMeal() {
  const world = createWorld({ seed: '見よう見まね' });
  world.tick = 600;
  const [parent] = world.characters;
  const other = { ...structuredClone(parent), id: 2, origin: 'visitor' };
  const child = { ...structuredClone(parent), id: 3, origin: 'birth', parents: [1, 2], generation: 1, ageTicks: world.tick };
  world.characters.push(other, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  parent.ageTicks = parent.lifespan - 2;
  const tree = world.trees[0];
  for (const actor of [parent, child]) {
    actor.personality.practice.fruit = baseHabitStyle(world, actor, 'fruit').threshold - 1;
    Object.assign(actor.character, {
      intent: 'carry', action: 'eat', actionTicks: actor === parent ? 2 : 0, carrying: 'fruit',
      target: { x: world.nest.x, y: world.nest.y }, path: [],
      carryingFrom: { x: tree.x, y: tree.y }, fruitHeritage: { ...tree.heritage },
    });
  }
  return world;
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'primary', loaded.error);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('親を見た後、親が光に還った後、子の習得後に再開しても家系の記録が通し実行と一致する', () => {
  const world = familyMeal();
  const [parent, , child] = world.characters;
  child.ageTicks = child.lifespan - 15;
  const uninterrupted = stepWorld(structuredClone(world), 15);
  let resumed = resume(stepWorld(world));
  const seen = child.personality.familyHabits.fruit;
  assert.equal(seen.parentId, parent.id);
  assert.equal(seen.learnedTick, undefined);
  assert.notEqual(seen.double, baseHabitStyle(world, child, 'fruit').double);

  resumed = resume(stepWorld(resumed));
  assert.equal(resumed.population.history[0].id, parent.id);
  resumed = resume(stepWorld(resumed));
  const p = resumed.characters.find(a => a.id === child.id).personality;
  const learned = { ...seen, learnedTick: resumed.tick };
  assert.deepEqual(p.familyHabits.fruit, learned);
  assert.deepEqual(p.gesture, { kind: 'fruit', tick: resumed.tick, double: seen.double });
  resumed = resume(stepWorld(resumed, 12));
  assert.deepEqual(resumed.population.history.find(a => a.id === child.id).familyHabits.fruit, learned);
  assert.deepEqual(resumed, uninterrupted);
});

function rejectChanges(world, changes) {
  const backup = JSON.stringify(world);
  for (const change of changes) {
    const copy = structuredClone(world);
    const child = [...copy.characters, ...copy.population.history].find(a => a.origin === 'birth');
    const p = child.personality ?? child;
    change(p.familyHabits.fruit, child, copy);
    assert.match(validateWorld(copy).error, /家系/, String(change));
    const loaded = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(copy), [BACKUP_KEY]: backup }));
    assert.equal(loaded.source, 'backup', String(change));
    assert.deepEqual(loaded.world, world);
  }
}

test('進行中のしぐさより後の習得時刻は受け入れない', () => {
  const world = stepWorld(familyMeal(), 4);
  const child = world.characters.find(a => a.origin === 'birth');
  assert.equal(child.personality.gesture.tick, world.tick - 1);
  rejectChanges(world, [e => { e.learnedTick = world.tick; }]);
});

test('生きている子に死因や死亡時刻が混ざっても家系の検証をすり抜けない', () => {
  const world = stepWorld(familyMeal(), 12);
  rejectChanges(world, [
    (e, child) => { child.cause = 'age'; e.parentId = 999; },
    (e, child, w) => { child.deathTick = w.tick + 2; e.learnedTick = w.tick + 1; },
  ]);
});

test('親子のID・目撃と習得の時刻・動き方・経験の矛盾は予備から復旧する', () => {
  const world = stepWorld(familyMeal());
  rejectChanges(world, [
    e => { e.parentId = 999; },
    e => { e.parentId = 3; },
    e => { e.seenTick = world.tick + 1; },
    e => { e.double = !e.double; },
    (e, child) => { child.personality.practice.fruit++; },
    (e, child, w) => { w.characters[0].personality.practice.fruit--; },
  ]);
  stepWorld(world, 12);
  rejectChanges(world, [
    e => { e.seenTick = world.population.history[0].deathTick + 1; e.learnedTick = world.tick; },
    e => { e.learnedTick = e.seenTick; },
    e => { e.learnedTick = world.tick + 1; },
    e => { e.double = !e.double; },
    (e, child) => { child.personality.practice.fruit--; },
  ]);
  const child = world.characters.find(a => a.origin === 'birth');
  child.ageTicks = child.lifespan - 1;
  stepWorld(world, 2);
  rejectChanges(world, [
    e => { delete e.learnedTick; },
    e => { e.learnedTick = world.tick; },
  ]);
});
