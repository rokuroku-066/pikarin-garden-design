import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { RESPONSE_TICKS, socialAction } from '../../src/character/social.js';
import { pettingPose } from '../../src/character/petting.js';

function frames(world) {
  socialAction(world, { type: 'pet' }, true);
  return Array.from({ length: RESPONSE_TICKS }, () => {
    const pose = pettingPose(world);
    world.tick++;
    return pose;
  });
}

test('なでられた子は照れて両手を寄せ、社交性と一緒に過ごした日に応じて笑顔になる', () => {
  const w = createWorld();
  const first = frames(w);
  assert.equal(first[0].smile, false);
  assert.equal(first[0].lift, 0);
  assert.equal(first.at(-1).lift, 0);
  assert.ok(first.some(p => p.lift > 0));
  assert.equal(first.at(-1).smile, true);
  assert.equal(pettingPose(w), null);
  assert.deepEqual(frames(w), first);
  const shyTicks = poses => poses.findIndex(p => p.smile);
  w.characters[0].traits.sociality = 0;
  assert.ok(shyTicks(frames(w)) > shyTicks(first));
  w.characters[0].traits.sociality = 1;
  assert.ok(shyTicks(frames(w)) < shyTicks(first));
  w.characters[0].traits.sociality = 0.5;
  for (const kind of ['play', 'gift', 'care']) {
    const history = w.social.history[kind];
    history.days = history.lastDay = 1;
    history.total = '1';
    const together = frames(w);
    assert.ok(shyTicks(together) < shyTicks(first));
    history.total = '5';
    assert.deepEqual(frames(w), together);
    history.days = history.lastDay = 0;
    history.total = '0';
  }
});

test('再開しても同じ頬と光を描けて、体内光が空でも笑う。作業・持ち物・別の応答が優先', () => {
  const w = createWorld();
  w.character.light = 0;
  const dark = frames(w).at(-1);
  assert.equal(dark.rise, 0);
  assert.ok(dark.smile);
  w.character.light = 100;
  assert.ok(frames(w).at(-1).rise > dark.rise);
  socialAction(w, { type: 'pet' }, true);
  const still = pettingPose(w, true);
  w.tick += Math.floor(RESPONSE_TICKS / 2);
  const before = structuredClone(w);
  assert.deepEqual(pettingPose(w), pettingPose(before));
  assert.deepEqual(pettingPose(w, true), still);
  assert.deepEqual(w, before);
  for (const action of ['walk', 'eat', 'sleep', 'shake', 'nestWork', 'gather', 'chop', 'shareLight']) {
    assert.equal(pettingPose({ ...w, character: { ...w.character, action } }), null, action);
  }
  for (const state of [{ character: { ...w.character, carrying: 'fruit' } },
    { personality: { gesture: { kind: 'bow' } } }, { treasures: { viewing: { kind: 'leaf' } } },
    { social: { ...w.social, seed: {} } }]) {
    assert.equal(pettingPose({ ...w, ...state }), null);
  }
  socialAction(w, { type: 'call' }, true);
  assert.equal(pettingPose(w), null);
});
