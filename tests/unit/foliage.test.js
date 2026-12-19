import test from 'node:test';
import assert from 'node:assert/strict';
import { drawBushLeaves } from '../../src/rendering/bush-flowers.js';
import { leafCluster } from '../../src/rendering/foliage.js';

function paint(draw, rx, ry, reverse = false, tones) {
  const pixels = new Map();
  const ctx = {
    fillRect(x, y, width, height) {
      assert.ok([x, y, width, height].every(Number.isInteger) && width > 0 && height > 0);
      for (let i = x; i < x + width; i++) for (let j = y; j < y + height; j++) {
        const dx = i - 30, dy = j - 40;
        assert.ok(Math.abs(dx) <= rx && Math.abs(dy) <= ry);
        const key = [reverse ? -dx : dx, dy].join(',');
        assert.ok(!pixels.has(key), '隣の横線と重ねない');
        pixels.set(key, this.fillStyle);
      }
    },
  };
  draw(ctx, Object.freeze({ x: 30, y: 40, rx, ry, reverse }), [0, 1, 2, 3, 4, 5], tones);
  return pixels;
}

test('茂みの葉は房の範囲内で左右反転し、小さな葉も同じ枝先に残る', () => {
  for (const [rx, ry] of [[2, 2], [5, 4], [8, 6], [12, 11]]) {
    const pixels = paint(drawBushLeaves, rx, ry);
    assert.ok(pixels.has('0,0'));
    assert.deepEqual(paint(drawBushLeaves, rx, ry, true), pixels);
    assert.deepEqual(paint(drawBushLeaves, rx, ry), pixels);
  }
  assert.equal(paint(drawBushLeaves, 0, 2).size, 0);
  assert.equal(paint(drawBushLeaves, 2, 0).size, 0);
});

test('同じ房で光の強さを切り替えても、葉の隙間と下端を保つ', () => {
  const draw = leafCluster([' 4 ', '331', '0 0']);
  const shadow = paint(draw, 1, 1);
  const light = paint(draw, 1, 1, false, [1, 2, 3, 4, 5]);
  assert.equal(shadow.size, 6);
  assert.ok(!shadow.has('0,1'));
  assert.deepEqual(light, new Map(Array.from(shadow, ([point, tone]) => [point, tone + 1])));
});
