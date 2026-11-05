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

  test(`描画外縁を加えても倍率を保ち、実セルに置いた全身が四隅に収まる: tile${tile}`, () => {
    const mapWidth = 40 * tile, mapHeight = 30 * tile;
    const widthWithMargin = mapWidth + 48, heightWithMargin = mapHeight + 50;
    const reference = { width: 32 * tile, height: 24 * tile };
    for (const [width, height] of screens) {
      const originalScale = gardenViewport(mapWidth, mapHeight, width, height, null, reference).width / mapWidth;
      for (const x of [0, 39]) for (const y of [0, 29]) {
        const bounds = { left: 24 + Math.round((x + 0.5) * tile) - 22,
          top: 44 + Math.round((y + 0.8) * tile) - 43, width: 44, height: 46 };
        const result = gardenViewport(widthWithMargin, heightWithMargin, width, height, bounds, reference);
        const scale = result.width / widthWithMargin;
        assert.equal(scale, originalScale, '外縁を倍率の基準にしない');
        assert.ok(Object.values(result).every(Number.isInteger));
        assert.ok(result.left <= 0 && result.top <= 0);
        assert.ok(result.left + result.width >= width && result.top + result.height >= height);
        assert.ok(result.left + bounds.left * scale >= 0 && result.top + bounds.top * scale >= 0);
        assert.ok(result.left + (bounds.left + bounds.width) * scale <= width);
        assert.ok(result.top + (bounds.top + bounds.height) * scale <= height);
      }
    }
  });
}
