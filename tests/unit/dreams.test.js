import test from 'node:test';
import assert from 'node:assert/strict';
import { drawDream } from '../../src/rendering/dreams.js';
import { gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';

function paint(layout, kind, time, bounds, appearance) {
  const marks = [], stack = [];
  const ctx = {
    canvas: { width: layout.pixelWidth, height: layout.pixelHeight }, fillStyle: 'black',
    save() { stack.push(this.fillStyle); },
    restore() { this.fillStyle = stack.pop(); },
    fillRect(x, y, w, h) { marks.push({ color: this.fillStyle, x, y, w, h }); },
  };
  const { x, y } = layout.characterPoint;
  drawDream(ctx, kind, x + layout.offsetX, y + layout.offsetY, time, bounds, null, appearance);
  assert.equal(stack.length, 0);
  assert.equal(ctx.fillStyle, 'black');
  return marks;
}

const scene = (x, y, compact = false) => gardenSceneLayout({ width: 40, height: 30, character: { x, y } }, { compact });

test('夢の小さな顔でも初代の姿を保ち、頬色と頭の模様を描き分ける', () => {
  const layout = scene(20, 14);
  const dream = appearance => paint(layout, 'butterfly', 0, null, appearance);
  const original = dream();
  assert.deepEqual(dream({ cheek: 'apricot', mark: 'plain' }), original);
  const peach = dream({ cheek: 'peach', mark: 'plain' });
  const changed = peach.filter((p, i) => p.color !== original[i].color);
  assert.equal(changed.length, 4);
  const withLeaves = dream({ cheek: 'peach', mark: 'leaves' });
  assert.deepEqual(withLeaves.slice(0, peach.length), peach);
  const leaves = withLeaves.slice(peach.length);
  assert.equal(leaves.length, 3);
  assert.ok(leaves.every(p => p.y < changed[0].y));
});

test('夢の題材ごとに違う絵が動き、同じ時刻に描き直すと同じ絵になる', () => {
  const layout = scene(20, 14);
  const colors = { butterfly: '#829cf0', play: '#f6a92f', fruit: '#e86450', flower: '#f789aa' };
  for (const [kind, color] of Object.entries(colors)) {
    const marks = paint(layout, kind, 0);
    const subject = marks.filter(p => p.color === color);
    assert.ok(subject.length);
    for (const other of Object.values(colors)) {
      if (other !== color) assert.ok(!marks.some(p => p.color === other));
    }
    assert.notDeepEqual(paint(layout, kind, 750).filter(p => p.color === color), subject);
    assert.deepEqual(paint(layout, kind, 0), marks);
  }
});

test('通常幅・縦長・横長で地図の四隅と中央にいる本人を避け、雲と泡を可視範囲に収める', () => {
  for (const [width, height, compact] of [[1440, 900, false], [375, 700, true], [320, 844, true], [844, 390, false]]) {
    for (const [x, y] of [[0, 0], [39, 0], [0, 29], [39, 29], [20, 14], [20, 0]]) {
      const layout = scene(x, y, compact);
      const { characterBounds: actor } = layout;
      const { visibleBounds: bounds } = gardenSceneViewport(layout, width, height);
      const marks = paint(layout, 'butterfly', 750, Object.freeze(bounds));
      assert.ok(marks.some(p => p.color === '#635786'));
      for (const rect of marks) {
        const { x, y, w, h } = rect;
        assert.ok([x, y, w, h].every(Number.isInteger));
        assert.ok(x >= bounds.left && x + w <= bounds.right && y >= bounds.top && y + h <= bounds.bottom);
        assert.ok(x + w <= actor.left || x >= actor.left + actor.width
          || y + h <= actor.top || y >= actor.top + actor.height);
      }
    }
  }
});

test('夢がない時と本人が画面外にいる時は泡だけを残さない', () => {
  const layout = scene(0, 0);
  assert.deepEqual(paint(layout, null, 0), []);
  const { visibleBounds } = gardenSceneViewport(layout, 375, 700, { center: { x: 39, y: 29 } });
  assert.deepEqual(paint(layout, 'play', 0, visibleBounds), []);
});
