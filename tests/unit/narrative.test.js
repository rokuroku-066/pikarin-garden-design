import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { describeAction } from '../../src/ui/narrative.js';
import { rememberSuccess } from '../../src/character/experience.js';

test('移動表示は保存された目的を使い、雨宿りを必ず木の下と決めつけない', () => {
  const w = createWorld(); w.character.action = 'walk'; w.character.intent = 'forage';
  assert.equal(describeAction(w), '覚えている実の木へ');
  w.character.action = 'shelter';
  assert.equal(describeAction(w), '雨宿りしながらひと休みしています');
});

test('通い先の表示は蓄えた経験を使い、未知の場所へ親しさを付け足さない', () => {
  const world = createWorld();
  Object.assign(world.character, { action: 'walk', intent: 'sunbathe', target: { ...world.nest } });
  assert.equal(describeAction(world), '日当たりを探して歩いています');
  for (let i = 0; i < 4; i++) rememberSuccess(world, 'sunbathe', world.nest);
  assert.equal(describeAction(world), 'ひかりを蓄えた場所へ');
});
