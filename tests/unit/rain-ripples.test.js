import test from 'node:test';
import assert from 'node:assert/strict';
import { hash } from '../../src/rendering/pixels.js';
import { drawPondRipples, drawPuddleRipple, rainDrop } from '../../src/rendering/rain-ripples.js';

test('木陰で届く粒だけが減り、増水で同じ粒の輪が大きくなる', () => {
  const positions = new Set();
  let shade = 0, sun = 0;
  const h = hash(5, 8, 128);
  for (let t = 0; t < 120000; t += 125) {
    const open = rainDrop(h, t, 0, 0);
    const shaded = rainDrop(h, t, .6, 0);
    assert.equal(rainDrop(h, t, 1, 1), null);
    if (shaded) {
      assert.deepEqual(shaded, open);
      shade++;
    }
    if (!open) continue;
    sun++;
    const flooded = rainDrop(h, t, 0, 1);
    assert.ok(flooded.spread > open.spread);
    assert.deepEqual({ ...flooded, spread: open.spread }, open);
    positions.add([open.u, open.v].join());
  }
  assert.ok(shade > 0 && shade < sun && positions.size > 1);
});

test('池の両側へ続く輪をマス内で描き分け、地面では水面だけに切る', () => {
  const world = { width: 3, height: 1, hydrology: { level: 1 },
    tiles: [1, 0, 1].map(shade => ({ terrain: 'water', shade })) };
  const before = structuredClone(world);
  const h = hash(1, 0, 15);
  for (const tile of [8, 12]) {
    const seen = new Set();
    let puddle = 0;
    for (let t = 0; t < 120000; t += 95) {
      for (let x = 0; x < world.width; x++) {
        const ctx = { fillRect(u, v, w, height) {
          assert.ok([u, v, w, height].every(Number.isInteger));
          assert.ok(u >= x * tile && u + w <= (x + 1) * tile && v >= 0 && v + height <= tile);
          seen.add(x);
        } };
        drawPondRipples(ctx, world, x, 0, tile, t, 15);
      }
      const mask = (x, y) => x >= 1 && y >= 1 && x + y < tile;
      const ctx = { fillRect(u, v) {
        assert.ok(mask(u - tile, v - tile));
        puddle++;
      } };
      drawPuddleRipple(ctx, tile, tile, tile, h, t, { puddle: 1 }, mask, '#abcdef');
    }
    assert.equal(seen.size, 3, '中央の波紋が両隣の木陰まで届いた');
    assert.ok(puddle > 0);
  }
  assert.deepEqual(world, before);
});
