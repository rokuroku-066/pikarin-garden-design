import test from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_DAY as DAY } from '../../src/core/config.js';
import { pikarinScale } from '../../src/rendering/pikarin.js';
import { gardenPoint, gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

const sizes = { small: 0.925, medium: 1, large: 1.075 };

function garden(x, y, ...builds) {
  const characters = builds.map((size, i) => ({
    id: i + 2, character: { x, y }, ageTicks: 2 * DAY, traits: { appearance: { size } },
  }));
  return { width: 40, height: 30, characters, character: characters[0].character };
}

test('生まれた時から成体まで同じ体格差を保ち、標準は従来の倍率で育つ（REQ-82）', () => {
  for (const [age, growth] of [[0, 0.55], [DAY, 0.775], [2 * DAY, 1], [10 * DAY, 1]]) {
    assert.equal(pikarinScale(age), growth);
    for (const [size, ratio] of Object.entries(sizes)) {
      assert.equal(pikarinScale(age, size), growth * ratio);
    }
  }
});

test('地図の四隅でも足元を動かさず、体格に合う範囲を追従してタップできる', () => {
  for (const compact of [false, true]) for (const x of [0, 39]) for (const y of [0, 29]) {
    const foot = gardenSceneLayout(garden(x, y, 'medium'), { compact }).characterPoint;
    for (const [size, ratio] of Object.entries(sizes)) {
      const scene = gardenSceneLayout(garden(x, y, size), { compact });
      const { placement, visibleBounds } = gardenSceneViewport(scene, compact ? 375 : 1280, 800);
      const { left, top, width, height } = scene.characterBounds;
      assert.deepEqual(scene.characterPoint, foot);
      assert.equal(width, 44 * ratio);
      assert.equal(height, 46 * ratio);
      assert(left >= visibleBounds.left && left + width <= visibleBounds.right);
      assert(top >= visibleBounds.top && top + height <= visibleBounds.bottom);
      const zoom = placement.width / scene.pixelWidth;
      const tap = dx => gardenPoint(scene, placement,
        placement.left + (scene.offsetX + foot.x + dx) * zoom,
        placement.top + (scene.offsetY + foot.y - 20 * ratio) * zoom);
      assert.deepEqual(tap(22 * ratio - 0.1).actorIds, [2]);
      assert.equal(tap(22 * ratio + 0.1).actor, false);
    }
  }
});

test('同じ日齢でも、初期配置とすれ違いで二人の体格に応じて間隔を取る', () => {
  const poses = new Map([[2, { x: 15, y: 14, moving: true, facing: 'right' }],
    [3, { x: 15, y: 14, moving: true, facing: 'left' }]]);
  for (const compact of [false, true]) for (const moving of [false, true]) {
    function gap(a, b) {
      const scene = gardenSceneLayout(garden(15, 14, a, b), { compact, poses: moving ? poses : null });
      const [p, q] = scene.figures.map(({ bounds }) => ({
        x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2,
      }));
      return Math.hypot(p.x - q.x, p.y - q.y);
    }
    const mixed = gap('small', 'large');
    assert(gap('small', 'small') < mixed && mixed < gap('large', 'large'));
    assert(Math.abs(mixed - gap('medium', 'medium')) <= 1, '体格の合計が同じなら差は画素の丸めだけ');
  }
});
