import test from 'node:test';
import assert from 'node:assert/strict';
import { dreamPlacement } from '../../src/rendering/dream-pair.js';

test('一人の夢は投影した本人と仲間を避け、画面端でも見切れない', () => {
  const view = { left: 0, top: 0, right: 640, bottom: 400 };
  for (const left of [0, 280, 560]) for (const top of [0, 160, 320]) {
    const focus = { id: 1, focused: true, bounds: { left, top, width: 80, height: 80 } };
    const other = { id: 2, bounds: { left, top: top + (top ? -80 : 80), width: 80, height: 80 } };
    const cloud = dreamPlacement([focus, other], null, view);
    assert.deepEqual(cloud.ids, [1]);
    assert.ok(cloud.x >= 0 && cloud.x + cloud.width <= view.right);
    assert.ok(cloud.y >= 0 && cloud.y + cloud.height <= view.bottom);
    for (const { bounds } of [focus, other]) {
      assert.ok(cloud.y + cloud.height <= bounds.top || cloud.y >= bounds.top + bounds.height);
    }
  }
});

test('追従中の子が画面外や移動中なら夢を描かない', () => {
  const view = { left: 0, top: 0, right: 480, bottom: 360 };
  const focus = { id: 1, focused: true, bounds: { left: -100, top: 160, width: 80, height: 80 } };
  assert.equal(dreamPlacement([focus], null, view), null);
  focus.bounds.left = 200;
  focus.pose = { moving: true };
  assert.equal(dreamPlacement([focus], null, view), null);
});
