import test from 'node:test';
import assert from 'node:assert/strict';
import { lilyPad, drawLilyPad } from '../../src/rendering/lily-pads.js';

function pond() {
  const tiles = Array.from({ length: 7 }, () => ({ terrain: 'water', shade: 0 }));
  tiles[0] = { terrain: 'land', grass: 1, fertility: 1, wear: 0 };
  return { width: 7, height: 1, tiles, hydrology: { level: 1 } };
}

test('浮き葉は岸から二マスまで。岸の踏み跡、水位、木陰、季節に応じて育つ', () => {
  const w = pond();
  const pad = (x, season = 1) => lilyPad(w, x, 0, 0x60000000, season, 1);
  assert.equal(pad(0), null);
  assert.ok(pad(1).size > pad(2).size);
  assert.equal(pad(1).open, true);
  assert.equal(pad(2).bud, false);
  assert.equal(lilyPad(w, 3, 0, 0, 1, 1), null);
  assert.equal(pad(6), null);
  assert.equal(pad(2, .5), null);
  w.hydrology.level = 0;
  assert.equal(pad(2), null);
  w.tiles[1].shade = .5;
  assert.equal(pad(1), null);
  w.tiles[1].shade = 0;
  w.tiles[0].wear = 1;
  assert.equal(pad(1), null);
});

test('よく茂った岸の花あかりを映し、日が沈むと同じ葉で花だけ閉じる', () => {
  const w = pond();
  w.tiles[0].flowerGlow = { color: '#ff9588', strength: 1 };
  w.tiles[3] = { ...w.tiles[0], flowerGlow: { color: '#9ddfff', strength: 1 } };
  const before = structuredClone(w);
  const day = lilyPad(w, 2, 0, 0, 1, 1);
  assert.equal(day.glow.color, '#9ddfff');
  assert.ok(day.open && day.bud);
  assert.deepEqual(lilyPad(w, 2, 0, 0, 1, 0), { ...day, open: false });
  const colors = new Set();
  drawLilyPad({ fillRect() { colors.add(this.fillStyle); } }, day, 0, 0, 8, 0);
  assert.ok(colors.has(day.glow.color));
  assert.deepEqual(w, before);
});

test('通常幅と狭幅で、つぼみ・花・二枚目の葉も池の一マスに収める', () => {
  const w = pond();
  for (const tile of [8, 12]) {
    const ctx = { fillRect(x, y) {
      assert.ok(x >= 0 && x < tile && y >= 0 && y < tile);
    } };
    for (const need of [0, .4, .6, .8]) for (const light of [0, 1]) {
      const pad = lilyPad(w, 1, 0, Math.floor(need * 2 ** 32), 1, light);
      for (let x = 0; x < tile; x++) for (let y = 0; y < tile; y++) {
        const hash = (x << 4) | (y << 12);
        drawLilyPad(ctx, pad, 0, 0, tile, hash);
        drawLilyPad(ctx, pad, 0, 0, tile, hash | 1);
      }
    }
  }
});
