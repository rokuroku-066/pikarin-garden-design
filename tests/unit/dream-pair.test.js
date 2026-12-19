import test from 'node:test';
import assert from 'node:assert/strict';
import { DREAM_HEIGHT, DREAM_WIDTH, dreamBeat, dreamPlacement } from '../../src/rendering/dream-pair.js';
import { PIKARIN_SIZE as size } from '../../src/rendering/pikarin.js';

const view = { left: 0.5, top: 0.5, right: size * 5, bottom: size * 6 };
const sleeper = (id, left, focused = false) => ({
  id, focused, bounds: { left, top: size * 3, width: size, height: size },
});
const pair = () => [sleeper(8, size * 1.5, true), sleeper(3, size * 2.5)];

function checkPlacement(figures, bounds, neighborId = 3) {
  const cloud = dreamPlacement(figures, neighborId, bounds);
  assert.ok(cloud);
  const { x, y, dots } = cloud;
  assert.ok(x >= bounds.left && x + DREAM_WIDTH <= bounds.right);
  assert.ok(y >= bounds.top && y + DREAM_HEIGHT <= bounds.bottom);
  for (const { bounds: box } of figures) {
    const right = box.left + box.width, bottom = box.top + box.height;
    assert.ok(x + DREAM_WIDTH <= box.left || x >= right || y + DREAM_HEIGHT <= box.top || y >= bottom);
    for (const [dx, dy] of dots) {
      assert.ok(dx >= bounds.left && dx < bounds.right && dy >= bounds.top && dy < bounds.bottom);
      assert.ok(dx < box.left || dx >= right || dy < box.top || dy >= bottom);
    }
  }
  return cloud;
}

test('個体番号や追従先によらず、画面の左から並べた二人の頭上に夢と泡を描く', () => {
  const figures = pair();
  const before = structuredClone(figures);
  const cloud = checkPlacement(figures, view);
  assert.deepEqual(cloud.ids, figures.map(f => f.id));
  assert.ok(cloud.y + DREAM_HEIGHT <= figures[0].bounds.top);
  for (const { bounds } of figures) {
    assert.ok(cloud.dots.some(([x, y]) => x >= bounds.left && x < bounds.left + bounds.width
      && y >= cloud.y + DREAM_HEIGHT && y < bounds.top));
  }
  const switched = figures.map(f => ({ ...f, focused: !f.focused })).reverse();
  assert.deepEqual(checkPlacement(switched, view, figures[0].id), cloud);
  assert.deepEqual(figures, before);
});

test('上にいる仲間の顔や体に雲と泡を重ねず、画面上端では足元へ移す', () => {
  const figures = pair();
  const plain = checkPlacement(figures, view);
  const top = figures[0].bounds.top;
  const neighbor = sleeper(5, plain.x);
  neighbor.bounds.top = top - neighbor.bounds.height;
  checkPlacement([...figures, neighbor], view);
  const below = checkPlacement(figures, { ...view, top });
  assert.ok(figures.every(f => below.y >= f.bounds.top + f.bounds.height));
  assert.equal(dreamPlacement(figures, 3, { ...view, top, bottom: top + size }), null);
});

test('相手の不在、画面外、移動中、雲の幅が足りないときは二人の夢を出さない', () => {
  const figures = pair();
  const [left, right] = figures;
  assert.equal(dreamPlacement([left], right.id, view), null);
  assert.equal(dreamPlacement([right], left.id, view), null);
  assert.equal(dreamPlacement(figures, left.id, view), null);
  for (const edge of ['left', 'right']) {
    assert.equal(dreamPlacement(figures, right.id, { ...view, [edge]: right.bounds.left }), null);
  }
  for (const moving of figures) {
    const poses = figures.map(f => ({ ...f, pose: { moving: f === moving } }));
    assert.equal(dreamPlacement(poses, right.id, view), null);
  }
  const center = right.bounds.left;
  const half = (DREAM_WIDTH - 1) / 2;
  assert.equal(dreamPlacement(figures, right.id, { ...view, left: center - half, right: center + half }), null);
});

const actor = () => ({
  ageTicks: 450, character: { action: 'sleep', actionTicks: 120 },
  personality: { dream: 'flower', flowerDreamColor: '#9ddfff' },
  traits: { hue: 0, activity: 0.4, metabolism: 0.7 },
});

test('夢に各自の花色・年齢・体色が残り、花色を覚えていないときや別の題材と区別できる', () => {
  const child = actor();
  const flower = dreamBeat(child, 800, 0);
  assert.equal(flower.color, child.personality.flowerDreamColor);
  assert.equal(flower.ageTicks, child.ageTicks);
  const other = actor();
  other.traits.hue = 1;
  other.personality.flowerDreamColor = '#ff9588';
  const second = dreamBeat(other, 800, 0);
  assert.notEqual(second.fur, flower.fur);
  assert.equal(second.color, other.personality.flowerDreamColor);
  for (const dream of ['flower', 'butterfly', 'fruit', 'play']) {
    const plain = dreamBeat({ ...child, personality: { dream } }, 800, 0);
    assert.equal(plain.kind, dream);
    assert.match(plain.color, /^#[0-9a-f]{6}$/i);
    assert.notEqual(plain.color, flower.color);
    if (dream !== 'flower') {
      const withColor = { ...child, personality: { ...child.personality, dream } };
      assert.equal(dreamBeat(withColor, 800, 0).color, plain.color);
    }
  }
});

test('寝ついた時刻と体質で動きが変わり、同時刻の描き直しと動きを減らす設定では静止する', () => {
  const child = actor(), before = structuredClone(child);
  const frames = a => [250, 750, 1500, 2500].map(time => dreamBeat(a, 800, time).rise);
  const motion = frames(child);
  assert.ok(new Set(motion).size > 1);
  assert.ok(motion.every(value => value >= 0 && value <= 1));
  for (const change of [{ character: { actionTicks: 30 } }, { traits: { activity: 0.9 } }, { traits: { metabolism: 0.2 } }]) {
    const other = actor();
    Object.assign(other.character, change.character);
    Object.assign(other.traits, change.traits);
    assert.notDeepEqual(frames(other), motion);
    assert.deepEqual(dreamBeat(other, 800, 0), dreamBeat(child, 800, 0));
  }
  assert.deepEqual(frames(child), motion);
  assert.deepEqual(child, before);
});
