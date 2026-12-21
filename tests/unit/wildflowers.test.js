import test from 'node:test';
import assert from 'node:assert/strict';
import { blossomName, drawBlossom, foldedTips } from '../../src/rendering/wildflowers.js';

// 茎の先を原点にした主花の画素。大きさと色を変えず、親から受け継いだ輪郭を比較する。
function head(heritage, pollen) {
  const pixels = new Map();
  const ctx = {
    fillRect(x, y, width, height) {
      assert.equal(width, 1);
      assert.equal(height, 1);
      assert.ok(Math.abs(x) <= 3 && Math.abs(y) <= 3);
      assert.match(this.fillStyle, /^#[a-f0-9]{6}$/);
      pixels.set(x + ',' + y, this.fillStyle);
    },
  };
  drawBlossom(ctx, 0, 0, { heritage, pollen }, '#ff9588', '#fffced', '#80325c');
  return pixels;
}

const spreads = [.1, .3, .5, .65, .9];

test('同じ花色でも枝の広がりと花房の密度が輪郭に表れる。番号や世代では変えない', () => {
  const forms = new Set();
  assert.deepEqual(head(), head({ branchSpread: .5, flowerCluster: .5 }));
  assert.deepEqual(spreads.map(branchSpread => blossomName({ branchSpread })), ['四弁', '杯形', '五弁', '八重', '星形']);
  for (const branchSpread of spreads) {
    for (const flowerCluster of [.25, .5]) {
      const heritage = Object.freeze({ branchSpread, flowerCluster });
      const pixels = head(heritage);
      assert.deepEqual(pixels, head({ ...heritage, family: 15, generation: 18 }));
      assert.equal(pixels.get('0,0'), '#ffdb55');
      assert.ok(pixels.size >= 30);
      forms.add([...pixels.keys()].join('/'));
    }
  }
  assert.equal(forms.size, 10);
});

test('花粉が残る花だけが芯の両側に花粉親の色を映す。花弁と芯の位置は保つ', () => {
  for (const branchSpread of spreads) {
    const flower = { branchSpread };
    const original = head(flower);
    assert.deepEqual(head(flower, { id: 2, heritage: {} }), original);
    const pollen = { id: 2, heritage: { color: '#9ddfff' } };
    const expected = new Map(original).set('-1,0', '#9ddfff').set('1,0', '#9ddfff');
    assert.deepEqual(head(flower, pollen), expected);
    assert.deepEqual(head(flower, { ...pollen, manual: true }), expected);
    assert.deepEqual(head(flower), original);
  }
});

test('日差しで花びらを寄せても上端に切れ込みや尖りが残る', () => {
  function tips(branchSpread) {
    const pixels = [];
    foldedTips({ fillRect: (...args) => pixels.push(args) }, 0, 0, { branchSpread }, '#fffced');
    return pixels;
  }
  assert.deepEqual(tips(.1), [[-1, -3, 1, 1], [1, -3, 1, 1]]);
  assert.deepEqual(tips(.9), [[0, -3, 1, 1]]);
});
