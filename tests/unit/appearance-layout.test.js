import test from 'node:test';
import { projectGarden } from '../support/projection.js';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { pikarinScale } from '../../src/rendering/pikarin.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';

const sizes = { small: 0.925, medium: 1, large: 1.075 };

function garden(x, y, ...builds) {
  const characters = builds.map((size, i) => ({
    id: i + 2, character: { x, y }, ageTicks: 2 * DAY, traits: { appearance: { size } },
  }));
  return { width: 48, height: 36, characters, character: characters[0].character };
}

test('生まれた時から成体まで同じ体格差を保ち、日齢に合わせて育つ（REQ-82）', () => {
  for (const [age, growth] of [[0, 0.55], [DAY, 0.775], [2 * DAY, 1], [10 * DAY, 1]]) {
    assert.equal(pikarinScale(age), growth);
    for (const [size, ratio] of Object.entries(sizes)) {
      assert.equal(pikarinScale(age, size), growth * ratio);
    }
  }
});

test('地図の四隅でも足元を動かさず、体格に合う範囲を追従してクリックできる', () => {
  for (const x of [0, 47]) for (const y of [0, 35]) {
    let previous = 0;
    for (const [size, ratio] of Object.entries(sizes)) {
      const world = garden(x, y, size);
      const scene = gardenSceneLayout(world);
      const view = projectGarden(world, scene);
      const { left, top, width, height } = view.characterBounds;
      assert.deepEqual(view.center, { x: x + .5, z: y + .5 });
      assert.equal(scene.figures[0].scale, ratio);
      assert.ok(width > previous);
      previous = width;
      assert.ok(left >= 0 && left + width <= view.pixelWidth);
      assert.ok(top >= 0 && top + height <= view.pixelHeight);
      assert.deepEqual(view.pick(left + width / 2, top + height / 2).actorIds, [2]);
      assert.equal(view.pick(left + 1.1 * width, top + height / 2).actorIds, undefined);
    }
  }
});

test('同じ日齢でも、初期配置とすれ違いで二人の体格に応じて間隔を取る', () => {
  const poses = new Map([[2, { x: 15, y: 14, moving: true, facing: 'right' }],
    [3, { x: 15, y: 14, moving: true, facing: 'left' }]]);
  for (const moving of [false, true]) {
    function gap(a, b) {
      const scene = gardenSceneLayout(garden(15, 14, a, b), { poses: moving ? poses : null });
      // 足元からの高さが異なるので、すれ違うふたりの体の中心で比べる。
      const [p, q] = scene.figures.map(f => ({ x: f.point.x, y: f.point.y - 20 * f.scale }));
      return Math.hypot(p.x - q.x, p.y - q.y);
    }
    const mixed = gap('small', 'large');
    assert(gap('small', 'small') < mixed && mixed < gap('large', 'large'));
    assert(Math.abs(mixed - gap('medium', 'medium')) <= 1, '体格の合計が同じなら差は丸めだけ');
  }
});
