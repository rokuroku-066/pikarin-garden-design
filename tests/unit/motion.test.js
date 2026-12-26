import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { createCharacterMotion } from '../../src/rendering/motion.js';
import { FixedClock } from '../../src/core/clock.js';

test('4方向の実歩行を補間し、到着後の向きと世界・乱数を保つ（CHECK-58）', () => {
  for (const [dx, dy, facing, arrivedFacing] of [
    [1, 0, 'right', 'left'], [-1, 0, 'left', 'right'],
    [0, 1, 'front', 'back'], [0, -1, 'back', 'front'],
  ]) {
    const w = createWorld(); const motion = createCharacterMotion();
    const { x, y } = w.character;
    motion.sample(w, 0);
    Object.assign(w.character, { x: x + dx, y: y + dy, moveCooldown: 2,
      facing: arrivedFacing, action: 'inspect' });
    w.tick++;
    const original = JSON.stringify(w);
    assert.deepEqual(motion.sample(w, 10), { x, y, moving: true, facing });
    assert.deepEqual(motion.sample(w, 385), { x: x + dx * 0.5, y: y + dy * 0.5, moving: true, facing });
    // 世界のtickを進めず、補間だけが終わった時に保存済みの向きへ戻す。
    assert.deepEqual(motion.sample(w, 760), { x: x + dx, y: y + dy, moving: false, facing: arrivedFacing });
    assert.equal(JSON.stringify(w), original);
  }
});

test('再開・別世界・複数セルの飛び・動き低減では未観測経路を補間しない', () => {
  const w = createWorld(); const motion = createCharacterMotion();
  motion.sample(w, 0);
  w.character.x += 3; w.tick += 9;
  w.character.facing = 'back';
  assert.deepEqual(motion.sample(w, 100), { x: w.character.x, y: w.character.y, moving: false, facing: 'back' });
  w.character.x++; w.tick++;
  assert.equal(motion.sample(w, 200, true).facing, 'back');
  assert.equal(motion.sample(w, 201).moving, false, '動き低減の解除で過去の移動を再生しない');
  motion.reset();
  assert.equal(motion.sample(w, 300).facing, 'back');
  const restored = structuredClone(w);
  restored.character.facing = 'front';
  assert.equal(motion.sample(restored, 400).facing, 'front');
  restored.tick -= 5; restored.character.facing = 'left';
  assert.deepEqual(motion.sample(restored, 500), { x: restored.character.x, y: restored.character.y,
    moving: false, facing: 'left' });
});

test('開始時に選んだ速度に歩行表示の所要時間も従う', () => {
  for (const speed of [0.5, 1, 2]) {
    const w = createWorld({ speed }); const motion = createCharacterMotion();
    motion.sample(w, 0); w.character.x++; w.character.moveCooldown = 2; w.tick++;
    w.character.facing = 'back';
    motion.sample(w, 10);
    assert.equal(motion.sample(w, 10 + 375 / speed).x, w.character.x - 0.5);
    assert.equal(motion.sample(w, 10 + 375 / speed).facing, 'right');
    assert.equal(motion.sample(w, 10 + 750 / speed).moving, false);
    assert.equal(motion.sample(w, 10 + 750 / speed).facing, 'back');
  }
});

test('停止中の実時間を除き、歩行途中の倍速変更では残りの歩幅だけを新しい速度で進める', () => {
  const w = createWorld(), motion = createCharacterMotion(), clock = new FixedClock();
  const start = w.character.x;
  function sample(now) {
    w.tick += clock.advance(now, w.config.speed);
    return motion.sample(w, clock.visualTime);
  }
  sample(0);
  w.character.x++;
  w.character.moveCooldown = 2;
  sample(500);
  const paused = sample(600);
  clock.resume(5600);
  assert.deepEqual(sample(5600), paused);
  assert.equal(clock.accumulated, 100);
  assert.equal(sample(5616).x, start + 116 / 750);
  w.config.speed = 2;
  assert.equal(sample(5632).x, start + 148 / 750);
  assert.equal(clock.visualTime, 632);
  assert.equal(clock.accumulated, 148);
  assert.equal(sample(5632 + 301).moving, false);
  assert.equal(w.tick, 5);
});

test('前の補間中に次の一歩が確定したら新しい実区間の向きへ切り替える', () => {
  const w = createWorld(), motion = createCharacterMotion();
  motion.sample(w, 0);
  w.character.x++; w.character.moveCooldown = 2; w.character.facing = 'left'; w.tick++;
  motion.sample(w, 10);
  assert.equal(motion.sample(w, 260).facing, 'right');
  w.character.y--; w.character.facing = 'front'; w.tick++;
  const before = JSON.stringify(w);
  const next = motion.sample(w, 300);
  assert.deepEqual(next, { x: w.character.x, y: w.character.y + 1, moving: true, facing: 'back' });
  assert.equal(motion.sample(w, 1050).facing, 'front');
  assert.equal(JSON.stringify(w), before);
});
