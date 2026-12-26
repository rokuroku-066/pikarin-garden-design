import test from 'node:test';
import assert from 'node:assert/strict';
import { baseHabitStyle, familyHabitsOf, habitStyleFor, observeFamilyHabits, watchingFamilyHabit } from '../../src/character/family-habits.js';
import { updatePersonality } from '../../src/character/personality.js';
import { describeAction } from '../../src/ui/narrative.js';
import { actorView } from '../../src/simulation/actors.js';
import { createWorld } from '../../src/simulation/world.js';

function family() {
  const world = createWorld({ seed: '親子のしぐさ' });
  world.tick = 100;
  const [parent] = world.characters;
  const other = { ...structuredClone(parent), id: 2, origin: 'visitor' };
  const child = { ...structuredClone(parent), id: 3, origin: 'birth', parents: [1, 2] };
  world.characters.push(other, child);
  Object.assign(parent.character, { x: 15, y: 14 });
  Object.assign(other.character, { x: 14, y: 12 });
  Object.assign(child.character, { x: 13, y: 12 });
  return { world, parent, other, child };
}

function eat(world, actor, learned = true) {
  if (learned) actor.personality.practice.fruit = baseHabitStyle(world, actor, 'fruit').threshold;
  Object.assign(actor.character, { action: 'eat', carrying: 'fruit', actionTicks: 3 });
  updatePersonality(actorView(world, actor), false);
}

test('距離4で始まったしぐさの場所と時刻だけを覚え、本人の経験や乱数は変わらない', () => {
  const { world, parent, other, child } = family();
  eat(world, parent);
  const { rngState } = world;
  const practice = { ...child.personality.practice };
  const first = { parentId: 1, x: 15, y: 14, seenTick: world.tick, double: parent.personality.gesture.double };
  observeFamilyHabits(world);
  assert.deepEqual(familyHabitsOf(child), { fruit: first });
  world.tick++;
  eat(world, other);
  observeFamilyHabits(world);
  assert.deepEqual(familyHabitsOf(child), { fruit: first });
  assert.deepEqual(child.personality.practice, practice);
  assert.equal(world.rngState, rngState);
});

test('距離5、睡眠中、同居する別の個体、しぐさの途中、本人がすでに覚えた場合は記録しない', () => {
  for (const change of [
    ({ parent }) => parent.character.x++,
    ({ child }) => { child.character.action = 'sleep'; },
    ({ child }) => { child.parents = [2, 4]; },
    ({ world }) => world.tick++,
    ({ world, child }) => eat(world, child),
  ]) {
    const actors = family();
    const { world, parent, child } = actors;
    eat(world, parent);
    change(actors);
    observeFamilyHabits(world);
    assert.deepEqual(familyHabitsOf(child), {}, String(change));
    assert.deepEqual(habitStyleFor(world, child, 'fruit'), baseHabitStyle(world, child, 'fruit'));
  }
});

test('親が初めて実を食べても、まだ癖になっていなければ子は覚えない', () => {
  const { world, parent, child } = family();
  eat(world, parent, false);
  assert.equal(parent.personality.practice.fruit, 1);
  assert.equal(parent.personality.gesture, null);
  observeFamilyHabits(world);
  assert.deepEqual(familyHabitsOf(child), {});
});

test('親子が初めて見たしぐさだけを字幕で知らせる', () => {
  const { world, parent, child, other } = family();
  eat(world, parent);
  observeFamilyHabits(world);
  const before = structuredClone(world);
  const pair = watchingFamilyHabit(world, child);
  assert.equal(pair.parent, parent);
  assert.equal(watchingFamilyHabit(world, parent).child, child);
  assert.equal(watchingFamilyHabit(world, other), null);
  assert.match(describeAction(actorView(world, child)), /1号の実の持ち方/);
  assert.deepEqual(world, before);
  child.character.action = 'sleep';
  assert.equal(watchingFamilyHabit(world, parent), null);
  child.character.action = 'explore';
  world.tick += 8;
  eat(world, parent);
  assert.equal(watchingFamilyHabit(world, parent), null);
});

test('両親が同時に同じしぐさを始めたら近い親、等距離なら並び順によらず小さいIDの親を選ぶ', () => {
  for (const tied of [false, true]) {
    const { world, parent, other, child } = family();
    if (tied) {
      Object.assign(parent.character, { x: 13, y: 13 });
      world.characters.reverse();
    }
    eat(world, parent);
    eat(world, other);
    observeFamilyHabits(world);
    assert.equal(familyHabitsOf(child).fruit.parentId, tied ? parent.id : other.id);
  }
});

test('花におじぎする親を見ても、自分で必要な回数を経験するまではおじぎが変わらない', () => {
  const { world, parent, other, child } = family();
  const model = baseHabitStyle(world, parent, 'bow');
  const own = baseHabitStyle(world, child, 'bow');
  assert.notEqual(model.double, own.double);
  assert.notEqual(model.threshold, own.threshold);
  const flower = world.flowers.find(item => item.phase === 'bloom');
  function bow(actor) {
    Object.assign(actor.character, { action: 'inspect', inspectKind: 'flower', inspectFlowerId: flower.id, actionTicks: 3 });
    updatePersonality(actorView(world, actor), false);
  }
  parent.personality.practice.bow = model.threshold - 1;
  bow(parent);
  eat(world, other);
  observeFamilyHabits(world);
  const seen = familyHabitsOf(child);
  assert.equal(seen.bow.parentId, parent.id);
  assert.equal(seen.fruit.parentId, other.id);
  for (let i = 0; i < own.threshold; i++) {
    assert.equal(child.personality.practice.bow, i);
    assert.equal(seen.bow.learnedTick, undefined);
    assert.deepEqual(habitStyleFor(world, child, 'bow'), own);
    world.tick += 5;
    bow(child);
  }
  assert.equal(seen.bow.learnedTick, world.tick);
  assert.deepEqual(habitStyleFor(world, child, 'bow'), { ...model, threshold: own.threshold });
  assert.deepEqual(child.personality.gesture, { kind: 'bow', tick: world.tick, double: model.double });
  assert.equal(seen.fruit.learnedTick, undefined);
});
