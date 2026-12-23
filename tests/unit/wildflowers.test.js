import test from 'node:test';
import assert from 'node:assert/strict';
import { blossomName, drawBlossom, flowerLayout, foldedTips } from '../../src/rendering/wildflowers.js';
import { butterflyPerch } from '../../src/rendering/emergence.js';

test('密集した小花の株元は縦横に散り、成長や風で動かず、芯も元のマスに残る', () => {
  const xs = new Set(), ys = new Set();
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    const flower = { x, y, id: y * 6 + x, phase: 'sprout' };
    const root = flowerLayout(flower, 12);
    xs.add(root.x % 12);
    ys.add(root.y % 12);
    for (const time of [0, 1200, 4800]) {
      const bloom = flowerLayout({ ...flower, phase: 'bloom' }, 12, time, true);
      assert.deepEqual([bloom.x, bloom.y, bloom.depth], [root.x, root.y, root.y / 12]);
      for (const height of [0, .5, 1]) {
        const { headX, headY } = flowerLayout({ ...flower, heritage: { height } }, 12, time);
        assert.deepEqual([Math.floor(headX / 12), Math.floor(headY / 12)], [x, y]);
      }
    }
  }
  assert.ok(xs.size >= 5 && ys.size >= 5);
});

test('蝶は訪花中だけ対象の芯の揺れに合わせ、株がなければ同じ場所の花に移らない', () => {
  const target = { x: 47, y: 35, id: 8, phase: 'bloom' };
  const world = { flowers: [target], weather: 'sunny' };
  const visitor = { phase: 'flower', targetFlowerId: target.id, visitTicks: 0 };
  assert.equal(butterflyPerch(visitor, world, 12, 0), null);
  visitor.visitTicks++;
  for (const time of [0, 3600, 7200]) {
    assert.deepEqual(butterflyPerch(visitor, world, 12, time), flowerLayout(target, 12, time));
  }
  world.flowers = [{ ...target, id: 9 }];
  assert.equal(butterflyPerch(visitor, world, 12, 0), null);
});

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
