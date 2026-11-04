import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';

test('歩行表示は隣接セルの間だけを補間し、世界や乱数を変えない', () => {
  const w = createWorld(); const motion = createCharacterMotion();
  motion.sample(w, 0);
  const x = w.character.x;
  w.character.x++; w.character.moveCooldown = 2; w.tick++;
  const original = JSON.stringify(w);
  assert.equal(motion.sample(w, 10).x, x);
  assert.equal(motion.sample(w, 385).x, x + 0.5);
  assert.equal(motion.sample(w, 760).x, x + 1);
  assert.equal(JSON.stringify(w), original);
});

test('再開・別世界・複数セルの飛び・動き低減では未観測経路を補間しない', () => {
  const w = createWorld(); const motion = createCharacterMotion();
  motion.sample(w, 0);
  w.character.x += 3; w.tick += 9;
  assert.equal(motion.sample(w, 100).x, w.character.x);
  w.character.x++; w.tick++;
  assert.equal(motion.sample(w, 200, true).x, w.character.x);
  motion.reset();
  assert.equal(motion.sample(w, 300).x, w.character.x);
  const restored = structuredClone(w);
  assert.equal(motion.sample(restored, 400).moving, false);
});

test('開始時に選んだ速度に歩行表示の所要時間も従う', () => {
  for (const speed of [0.5, 1, 2]) {
    const w = createWorld({ speed }); const motion = createCharacterMotion();
    motion.sample(w, 0); w.character.x++; w.character.moveCooldown = 2; w.tick++;
    motion.sample(w, 10);
    assert.equal(motion.sample(w, 10 + 375 / speed).x, w.character.x - 0.5);
    assert.equal(motion.sample(w, 10 + 750 / speed).moving, false);
  }
});
