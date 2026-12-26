import test from 'node:test';
import assert from 'node:assert/strict';
import { blossomName, flowerLayout, petalCount } from '../../src/rendering/wildflowers.js';
import { flowerTip } from '../../src/rendering/three/grove.js';

test('密集した小花の株元は縦横に散り、成長しても芯は元のマスに残る', () => {
  const xs = new Set(), ys = new Set();
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    const flower = { x, y, id: y * 6 + x, phase: 'sprout', progress: .2 };
    const root = flowerLayout(flower);
    xs.add((root.x - x).toFixed(3));
    ys.add((root.y - y).toFixed(3));
    assert.deepEqual(flowerLayout({ ...flower, phase: 'bloom' }), root);
    for (const height of [0, .5, 1]) {
      const tip = flowerTip({ ...flower, heritage: { height } });
      assert.deepEqual([Math.floor(tip.x), Math.floor(tip.z)], [x, y]);
    }
  }
  assert.ok(xs.size >= 5 && ys.size >= 5);
});

test('枝の広がりから庭と見本に使う花の形と花弁数を決める', () => {
  const forms = [.1, .3, .5, .65, .9].map(branchSpread => blossomName({ branchSpread }));
  assert.deepEqual(forms, ['四弁', '杯形', '五弁', '八重', '星形']);
  assert.deepEqual(forms.map(petalCount), [4, 5, 5, 10, 6]);
});
