import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedClock } from '../../src/core/clock.js';

test('30fps・144fpsでも同じ経過時間のtick数になる', () => {
  function ticks(fps, speed = 1) {
    const clock = new FixedClock();
    let total = 0;
    for (let frame = 0; frame <= fps * 60; frame++) total += clock.advance(frame * 1000 / fps, speed);
    return total;
  }
  assert.equal(ticks(30), 240);
  assert.equal(ticks(144), 240);
  assert.equal(ticks(30, 0.5), 120);
  assert.equal(ticks(144, 2), 480);
});

test('長い中断・非表示からの再開でオフライン時間を進めない', () => {
  const clock = new FixedClock();
  clock.advance(0);
  assert.equal(clock.advance(250), 1);
  assert.equal(clock.advance(300), 0);
  assert.equal(clock.advance(3600000), 0);
  assert.equal(clock.visualTime, 300);
  assert.equal(clock.advance(3600200), 1);
  clock.reset();
  assert.equal(clock.advance(7200000), 0);
  assert.equal(clock.visualTime, 0);
  assert.equal(clock.advance(7200250), 1);
});
