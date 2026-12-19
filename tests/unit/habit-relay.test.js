import test from 'node:test';
import assert from 'node:assert/strict';
import { habitRelays } from '../../src/records/habit-relay.js';

function memory(id, parentId, learnedTick = id) {
  const record = { id, parents: parentId ? [parentId] : [], personality: { habitMoments: { bow: { learnedTick } } } };
  if (parentId) record.personality.familyHabits = { bow: { parentId, learnedTick } };
  return record;
}

test('選んだ子を通る最長の列を選び、同じ長さなら習得の新しい子、同時なら若い番号をたどる', () => {
  const first = memory(1);
  const past = { id: 1, parents: [], cause: 'age', ...first.personality };
  const world = { population: { history: [past] }, characters: [
    memory(2, 1), memory(3, 1), memory(4, 2), memory(5, 3, 10), memory(6, 2, 10), memory(7, 1, 11),
  ] };
  const before = structuredClone(world);
  const ids = id => habitRelays(world, id)[0].line.map(actor => actor.id);
  assert.deepEqual(ids(1), [1, 3, 5]);
  assert.deepEqual(ids(2), [1, 2, 6]);
  assert.deepEqual(ids(4), [1, 2, 4]);
  assert.deepEqual(ids(7), [1, 7]);
  assert.deepEqual(world, before);
});

test('見ただけ、自分で習得、覚えた日の記録の欠落では列をつながない', () => {
  const world = { population: { history: [] }, characters: [
    memory(1), memory(2, 1), memory(3, 2), memory(4, 3), memory(5, 4, null), memory(6),
  ] };
  const [, gap, , , , other] = world.characters;
  delete gap.personality.habitMoments;
  other.parents = [4];
  for (const id of [1, 2, 5, 6]) assert.deepEqual(habitRelays(world, id), []);
  assert.deepEqual(habitRelays(world, 3)[0].line.map(a => a.id), [3, 4]);
});

test('長い列でも家系の深さに応じて再帰しない', () => {
  const history = Array.from({ length: 10000 }, (_, i) =>
    ({ id: i + 1, cause: 'age', ...memory(i + 1, i).personality }));
  const world = { population: { history: history.reverse() }, characters: [] };
  assert.equal(habitRelays(world, 500)[0].line.length, history.length);
});
