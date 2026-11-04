import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';

test('移動表示は保存された目的を使い、雨宿りを必ず木の下と決めつけない', () => {
  const w = createWorld(); w.character.action = 'walk'; w.character.intent = 'forage';
  assert.equal(describeAction(w), '覚えている実の木へ');
  w.character.action = 'shelter';
  assert.equal(describeAction(w), '雨がやむのを待っています');
});
