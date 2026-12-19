import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOTSTEP_WEAR } from '../../src/core/config.js';
import { cloverExclusions, drawPathClover, pathClover, PATH_WEAR } from '../../src/rendering/path-clover.js';

const meadow = Object.freeze({ terrain: 'land', visits: 3, wear: PATH_WEAR, grass: 1, moisture: 1 });

test('踏み跡だけが残る時期を過ぎると普通の草に戻る。未訪問・水面・石は対象外', () => {
  for (const patch of [{ terrain: 'water' }, { stone: true }, { visits: 0 }, { visits: 1 }, { shallow: 0.01 },
    { wear: FOOTSTEP_WEAR }, { wear: 0 }, { wear: PATH_WEAR + 0.001 }, { grass: 0 }, { puddle: 1 }]) {
    assert.equal(pathClover({ ...meadow, ...patch }, 0), null, JSON.stringify(patch));
  }
  assert(pathClover(meadow, 0xffffffff).bloom);
});

test('同じ場所で草、水分、水たまりの変化に応じて葉と白花が出入りする', () => {
  const at = patch => pathClover({ ...meadow, ...patch }, 0x80000000);
  assert.equal(at({ grass: 0.4 }), null);
  assert.equal(at({ grass: 0.8, moisture: 0.5 }).bloom, false);
  assert.equal(at({ grass: 0.8, moisture: 0.8 }).bloom, true);
  assert.equal(at({ grass: 0.8, moisture: 0.8, puddle: 0.5 }), null);
});

test('花や種、庭の飾りのあるマスを空け、道を照らす花あかりを優先する', () => {
  const world = { width: 40, flowers: [{ x: 1, y: 2 }], seeds: [{ x: 0, y: 0 }], ornaments: [{ x: 39, y: 29 }] };
  world.flowerSeeds = [{ x: 1, y: 0, flight: 0 }, { x: 2, y: 0, flight: 20 }];
  assert.deepEqual(cloverExclusions(world), new Set([81, 0, 1, 1199]));
  assert.equal(pathClover({ ...meadow, flowerGlow: { color: '#ffb6d8', strength: 1 } }, 0), null);
});

test('三つ葉は向きや花の有無によらず通常・狭幅とも自分のマスに収まる', () => {
  for (const tile of [8, 12]) {
    const ctx = {
      fillRect(x, y, width, height) {
        assert([x, y, width, height].every(Number.isInteger));
        assert(x >= 0 && y >= 0 && x + width <= tile && y + height <= tile);
      },
    };
    for (const hash of [0, 1, 0xfffffffe, 0xffffffff, 0x5050, 0x5051]) {
      for (const bloom of [false, true]) {
        const clover = { ...pathClover(meadow, hash), bloom };
        drawPathClover(ctx, clover, 0, 0, tile, hash, {});
      }
    }
  }
});
