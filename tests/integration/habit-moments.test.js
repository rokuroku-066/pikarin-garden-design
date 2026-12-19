import test from 'node:test';
import assert from 'node:assert/strict';
import { baseHabitStyle, habitStyleFor } from '../../src/character/family-habits.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, saveWorld, validateWorld } from '../../src/persistence/storage.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { memoryStorage } from '../support/memory-storage.js';

function meal(world, actor, light, actionTicks = 0) {
  const tree = world.trees[0];
  Object.assign(actor.character, {
    action: 'eat', intent: 'carry', actionTicks, light, carrying: 'fruit',
    target: { x: world.nest.x, y: world.nest.y }, path: [],
    carryingFrom: { x: tree.x, y: tree.y }, fruitHeritage: { ...tree.heritage },
  });
}

function resume(world) {
  const storage = memoryStorage();
  assert.deepEqual(saveWorld(world, storage), { ok: true });
  const loaded = loadWorld(storage);
  assert.equal(loaded.source, 'primary', loaded.error);
  assert.deepEqual(loaded.world, world);
  return loaded.world;
}

test('食事のたびに再開しても経験ごとの体内光は通し実行と一致し、習得後は増えない', () => {
  const world = createWorld();
  world.tick = 600;
  let resumed = structuredClone(world);
  const initial = structuredClone(world.character);
  const { threshold } = baseHabitStyle(world, world.characters[0], 'fruit');
  const lights = [];
  let learned;
  for (let i = 1; i <= threshold + 1; i++) {
    for (const garden of [world, resumed]) {
      Object.assign(garden.character, structuredClone(initial));
      meal(garden, garden.characters[0], i <= threshold ? 20 * i + 0.75 : 5);
      stepWorld(garden, 3);
    }
    if (i <= threshold) lights.push(Math.round(world.character.light));
    if (i === threshold) learned = { learnedTick: world.tick, weather: world.weather,
      x: world.character.x, y: world.character.y };
    resumed = resume(resumed);
    assert.deepEqual(resumed.personality.habitMoments.fruit, { lights, ...learned });
    if (learned) assert.equal(resumed.personality.gesture.double, true);
    assert.deepEqual(stepWorld(resumed, 21), stepWorld(world, 21));
  }
});

// 親は以前より明るく、子は暗くなった食卓。親は子が実を持ち上げる前に光に還る。
function familyMeal() {
  const world = createWorld();
  world.tick = 600;
  const [parent] = world.characters;
  const other = { ...structuredClone(parent), id: 2, origin: 'visitor' };
  const child = { ...structuredClone(parent), id: 3, origin: 'birth', parents: [1, 2], generation: 1, ageTicks: world.tick };
  world.characters.push(other, child);
  Object.assign(world.population, { nextId: 4, arrivals: 1, births: 1 });
  parent.ageTicks = parent.lifespan - 2;
  for (const actor of [parent, child]) {
    const count = baseHabitStyle(world, actor, 'fruit').threshold - 1;
    actor.personality.practice.fruit = count;
    actor.personality.habitMoments = { fruit: { lights: Array(count).fill(actor === parent ? 20 : 80) } };
  }
  meal(world, parent, 80, 2);
  meal(world, child, 20);
  return world;
}

test('親が体内光の変化から覚えた二度の持ち上げ方を、親が光に還った後も子が覚えられる', () => {
  const world = familyMeal();
  const uninterrupted = stepWorld(structuredClone(world), 3);
  const [parent, , child] = world.characters;
  assert.equal(baseHabitStyle(world, parent, 'fruit').double, false);
  let resumed = resume(stepWorld(world));
  assert.equal(parent.personality.gesture.double, true);
  assert.equal(child.personality.familyHabits.fruit.double, true);
  resumed = resume(stepWorld(resumed));
  const [past] = resumed.population.history;
  assert.equal(past.id, parent.id);
  assert.equal(habitStyleFor(resumed, past, 'fruit').double, true);
  assert.equal(resumed.characters.find(a => a.id === child.id).personality.familyHabits.fruit.learnedTick, undefined);
  resumed = resume(stepWorld(resumed));
  const p = resumed.characters.find(a => a.id === child.id).personality;
  assert.equal(p.habitMoments.fruit.lights.at(-1), 20);
  assert.equal(p.habitMoments.fruit.learnedTick, p.familyHabits.fruit.learnedTick);
  assert.equal(p.gesture.double, true);
  assert.deepEqual(resumed, uninterrupted);
});

test('練習時の体内光や習得した時の情景、親子の記録が矛盾する主保存は予備から復旧する', () => {
  const world = stepWorld(familyMeal(), 12);
  const backup = JSON.stringify(world);
  for (const corrupt of [
    m => { m.lights[0] = 101; },
    m => { m.lights[0] = 0.5; },
    m => { m.lights.pop(); },
    m => { m.learnedTick = world.tick + 1; },
    m => { m.weather = 'storm'; },
    m => { m.x = world.width; },
    m => { m.learnedTick++; }, // 親を見て覚えた記録と本人の場面が食い違う。
    (m, parent) => { parent.learnedTick++; }, // 子の目撃より後に親が習得している。
    (m, parent) => { parent.lights.reverse(); }, // 子が見た動きと親の光の変化が合わない。
  ]) {
    const copy = structuredClone(world);
    const child = copy.characters.find(a => a.origin === 'birth');
    corrupt(child.personality.habitMoments.fruit, copy.population.history[0].habitMoments.fruit);
    assert.match(validateWorld(copy).error, /家系/, String(corrupt));
    const restored = loadWorld(memoryStorage({ [SAVE_KEY]: JSON.stringify(copy), [BACKUP_KEY]: backup }));
    assert.equal(restored.source, 'backup', String(corrupt));
    assert.deepEqual(restored.world, world);
  }
});
