import test from 'node:test';
import assert from 'node:assert/strict';
import { gardenViewport } from '../../src/rendering/viewport.js';

const screens = [[320, 568], [375, 900], [900, 375], [1440, 900], [2560, 720]];

for (const tile of [12, 8]) {
  test(`広い庭でも同じ画面でドット倍率と見えるセル数を保つ: tile${tile}`, () => {
    const reference = { width: 32 * tile, height: 24 * tile };
    for (const [width, height] of screens) {
      const original = gardenViewport(reference.width, reference.height, width, height);
      const expanded = gardenViewport(40 * tile, 30 * tile, width, height, null, reference);
      const oldScale = original.width / reference.width, newScale = expanded.width / (40 * tile);
      assert.equal(newScale, oldScale);
      assert.equal(width / (newScale * tile), width / (oldScale * tile));
      assert.equal(height / (newScale * tile), height / (oldScale * tile));
      assert.equal(expanded.width, original.width * 1.25);
      assert.equal(expanded.height, original.height * 1.25);
    }
  });

  test(`拡張後の四隅で主役の全身と余白なしを保つ: tile${tile}`, () => {
    const mapWidth = 40 * tile, mapHeight = 30 * tile;
    const reference = { width: 32 * tile, height: 24 * tile };
    for (const [width, height] of screens) {
      for (const left of [0, mapWidth - 44]) for (const top of [0, mapHeight - 44]) {
        const bounds = { left, top, width: 44, height: 44 };
        const result = gardenViewport(mapWidth, mapHeight, width, height, bounds, reference);
        const scale = result.width / mapWidth;
        assert.ok(Object.values(result).every(Number.isInteger));
        assert.ok(result.left <= 0 && result.top <= 0);
        assert.ok(result.left + result.width >= width && result.top + result.height >= height);
        assert.ok(result.left + left * scale >= 0 && result.top + top * scale >= 0);
        assert.ok(result.left + (left + 44) * scale <= width && result.top + (top + 44) * scale <= height);
      }
    }
  });
}
