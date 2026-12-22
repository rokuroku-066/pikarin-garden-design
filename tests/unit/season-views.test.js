import test from 'node:test';
import assert from 'node:assert/strict';
import { nightPaths } from '../../src/rendering/living-light.js';
import { orchardBloom } from '../../src/rendering/orchard-bloom.js';

test('最も明るい草から分岐し、列の端や光が消えたところを飛び越えない', () => {
  const w = { width: 4, tiles: Array.from({ length: 12 }, () => ({})) };
  for (const i of [1, 3, 4, 5, 6, 9]) w.tiles[i].lightGrass = { strength: .5 };
  w.tiles[6].legacyGlow = { strength: .3 };
  const before = structuredClone(w);
  const depths = () => [...nightPaths(w)].map(([i, p]) => [i, p.depth]);
  assert.deepEqual(depths(), [[1, 2], [3, 0], [4, 2], [5, 1], [6, 0], [9, 2]]);
  assert.deepEqual(w, before);
  w.tiles[5].lightGrass.strength = .1;
  assert.deepEqual(depths(), [[1, 0], [3, 0], [4, 0], [6, 0], [9, 0]]);
  w.tiles[5].lightGrass.strength = .5;
  w.tiles[5].flowerGlow = { strength: .6 };
  assert.equal(nightPaths(w).get(5).depth, 0);
});

test('果樹の花は形質を映し、熟した実を採っても残りの花は同じ段階', () => {
  const tree = { growth: .95, vitality: .9, fruit: 2.25, heritage: { flowerCluster: .8, leafWidth: .7 } };
  const flowers = orchardBloom(tree);
  assert.equal(flowers.count, 3);
  assert.deepEqual(orchardBloom({ ...tree, fruit: 1.25 }), flowers);
  const child = orchardBloom({ ...tree, heritage: { flowerCluster: 0, leafWidth: .1 } });
  assert.equal(child.count, 1);
  assert.notEqual(child.colors, flowers.colors);
  for (const state of [{ fruit: 1 }, { fruit: 1.8 }, { growth: .7 }, { vitality: .15 }, { heritage: undefined }]) {
    assert.equal(orchardBloom({ ...tree, ...state }), null);
  }
});
