import test from 'node:test';
import assert from 'node:assert/strict';
import { hash } from '../../src/rendering/pixels.js';
import { drawPlume } from '../../src/rendering/plumes.js';

const palette = { tuft: '#6aaa63', tuftLight: '#c5e889', leavesDark: '#557d50' };

function draw(x, y, age = 8, kind = 'gold', wind = null) {
  const left = x * 12, top = y * 12;
  let root;
  const ctx = {
    fillRect(px, py, width, height) {
      assert.ok([px, py, width, height].every(Number.isInteger));
      assert.ok(px >= left && py >= top && px + width <= left + 12 && py + height <= top + 12);
      // 株元の濃い葉の中央から、マス内の位置を読む。
      if (this.fillStyle === palette.leavesDark && width === 3 && height === 1) {
        root = { x: px + 1 - left, y: py + 1 - top };
      }
    },
  };
  drawPlume(ctx, { age, kind }, left, top, hash(x, y, 42), wind, palette);
  assert.ok(root);
  return root;
}

test('穂が密集しても、同じ列で左右に、同じ行で上下に株元が散る', () => {
  const xs = new Set(), ys = new Set();
  for (let i = 0; i < 32; i++) {
    xs.add(draw(12, i).x);
    ys.add(draw(i, 12).y);
  }
  assert.ok(xs.size >= 5 && ys.size >= 5, `横${xs.size}通り、縦${ys.size}通り`);
});

test('金と銀の穂は成長や風で株元が動かず、葉と穂先もマスに収まる', () => {
  const winds = [null, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }];
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const root = draw(x, y);
    for (const age of [1, 5, 8, 13, 16]) for (const wind of winds) {
      assert.deepEqual(draw(x, y, age, 'silver', wind), root);
    }
  }
});
