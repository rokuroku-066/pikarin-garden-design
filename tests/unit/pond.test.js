import test from 'node:test';
import assert from 'node:assert/strict';
import { drawPond, drawShallow } from '../../src/rendering/pond.js';

const palette = { grass: ['a', 'b', 'grass'], tuft: 'tuft', tuftLight: 'light', leaves: 'leaves' };

// 3×3マスの中央だけに描き、隣の陸や水面へのはみ出しも調べる。
function sample(tile, world, h = 1, time = 0) {
  const pixels = Array(tile * tile).fill(null);
  const pattern = { pixelWidth: tile * 3, levels: new Uint8Array(9 * tile * tile).fill(127) };
  const ctx = {
    fillRect(x, y, width, height) {
      assert([x, y, width, height].every(Number.isInteger));
      assert(width > 0 && height > 0 && x >= tile && y >= tile && x + width <= tile * 2 && y + height <= tile * 2);
      for (let j = 0; j < height; j++) {
        const start = (y + j - tile) * tile + x - tile;
        pixels.fill(this.fillStyle, start, start + width);
      }
    },
  };
  const cell = world.tiles[4];
  if (cell.terrain === 'water') drawPond(ctx, world, 1, 1, tile, h, time, palette, pattern);
  else drawShallow(ctx, world, cell, 1, 1, tile, time, pattern);
  return pixels;
}

test('孤立した池も中央に水面を残し、隣が水か浅瀬になれば岸を開く', () => {
  for (const tile of [8, 12]) {
    const world = { width: 3, height: 3, simulationVersion: 51, weather: 'sunny',
      tiles: Array.from({ length: 9 }, () => ({ terrain: 'water' })) };
    const open = sample(tile, world);
    for (const [i, cell] of world.tiles.entries()) if (i !== 4) cell.terrain = 'land';
    const isolated = sample(tile, world);
    const middle = tile * (tile >> 1) + (tile >> 1), top = tile >> 1;
    assert.equal(isolated[middle], open[middle]);
    assert.notEqual(isolated[top], open[top]);
    assert(new Set(isolated).size >= 3);
    world.tiles[1].shallow = .7;
    assert.equal(sample(tile, world)[top], open[top]);
    world.tiles[1].terrain = 'water';
    assert.equal(sample(tile, world)[top], open[top]);
    world.weather = 'rain';
    const before = structuredClone(world);
    const rain = sample(tile, world, 0, 800);
    assert.deepEqual(sample(tile, world, 0, 800), rain);
    assert.deepEqual(world, before);
  }
});

test('浅瀬は上下左右の池から広がり、乾燥で同じ位置から引く', () => {
  for (const tile of [8, 12]) for (const neighbor of [1, 3, 5, 7]) {
    const world = { width: 3, height: 3, tiles: Array.from({ length: 9 }, () => ({ terrain: 'land' })) };
    const shore = world.tiles[4];
    shore.shallow = .8;
    world.tiles[0].terrain = 'water';
    assert(!sample(tile, world).some(Boolean));
    world.tiles[neighbor].terrain = 'water';
    const wide = sample(tile, world);
    shore.shallow = .3;
    const narrow = sample(tile, world);
    assert(narrow.some(Boolean) && narrow.every((color, index) => !color || wide[index]));
    assert(wide.filter(Boolean).length > narrow.filter(Boolean).length);
    shore.shallow = 0;
    assert(!sample(tile, world).some(Boolean));
  }
});
