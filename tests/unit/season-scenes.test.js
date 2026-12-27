import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateFlowers } from '../../src/simulation/ecology.js';
import { updateHydrology } from '../../src/simulation/hydrology.js';
import { tileAt, reachableIndices } from '../../src/simulation/spatial.js';
import { treeShadeAt } from '../../src/simulation/tree-structure.js';
import { branchTips } from '../../src/rendering/three/grove.js';
import { rainbowStrength } from '../../src/rendering/three/rainbow.js';
import { updateSeasons, growLandmark, isSnowing, RAINBOW_TICKS } from '../../src/simulation/seasons.js';
import { seasonBlend } from '../../src/rendering/seasons.js';

function weather(world, name, intervals) {
  world.weather = name;
  for (let i = 0; i < intervals; i++) {
    world.tick += 20;
    updateSeasons(world);
    updateHydrology(world);
  }
}

test('日中の雨上がりに一度だけ虹を抽選し、陰ると消える。夜間と雪上がりには出ない', () => {
  for (const [seed, season, tick, rainbow] of [
    ['晴れ間', 'spring', 400, true],
    ['晴れ間', 'spring', 800, false],
    ['青空', 'spring', 400, false],
    ['晴れ間', 'spring', 1600, false],
    ['晴れ間', 'winter', 400, false],
  ]) {
    const w = createWorld({ seed, season }), rng = w.rngState;
    w.tick = tick - 40;
    weather(w, 'rain', 1);
    assert.equal(isSnowing(w), season === 'winter');
    weather(w, 'sunny', 1);
    assert.equal(w.seasons.rainbow, rainbow ? tick : null);
    assert.equal(w.rngState, rng);
    const resumed = structuredClone(w);
    weather(w, 'cloudy', 1);
    assert.equal(w.seasons.rainbow, null);
    weather(resumed, 'sunny', RAINBOW_TICKS / 20);
    assert.equal(resumed.seasons.rainbow, null);
    assert.equal(resumed.diary.filter(e => e.type === 'rainbow').length, Number(rainbow));
  }
});

test('虹は表示中の tick の間も濃くなり、消える直前まで薄れる。再描画で時刻を進めない', () => {
  const world = createWorld();
  world.tick = 400;
  assert.equal(rainbowStrength(world), 0);
  world.seasons.rainbow = world.tick;
  assert.equal(rainbowStrength(world), 0);
  assert.ok(0 < rainbowStrength(world, .5) && rainbowStrength(world, .5) < rainbowStrength(world, 1));
  world.tick += RAINBOW_TICKS / 2;
  assert.equal(rainbowStrength(world), 1);
  world.tick = world.seasons.rainbow + RAINBOW_TICKS - 1;
  const before = structuredClone(world);
  const fading = rainbowStrength(world, .5);
  assert.ok(rainbowStrength(world) > fading && fading > 0);
  assert.equal(rainbowStrength(world, 1), 0);
  assert.equal(rainbowStrength(before, .5), fading);
  assert.deepEqual(world, before);
});

test('長雨が岸から低地へ広がり、晴天で退く。通行・地形と乱数は保つ', () => {
  const w = createWorld({ terrain: 'waterside' }), rng = w.rngState;
  const ground = w.tiles.map(t => t.terrain), reachable = reachableIndices(w, w.nest);
  const inland = () => w.tiles.filter(t => !t.shore && t.shallow > 0);
  weather(w, 'rain', 20);
  assert.equal(inland().length, 0);
  weather(w, 'rain', 24);
  assert.ok(inland().length > 5);
  // 深い浅瀬を辿ると元の池に戻れる。
  for (const [index, t] of w.tiles.entries()) {
    if (t.shore || !t.shallow) continue;
    let points = new Set([index]);
    for (let distance = 0; distance < 4; distance++) {
      for (const i of [...points]) for (const k of [i - 1, i + 1, i - w.width, i + w.width]) {
        if (w.tiles[k]?.terrain === 'water' || w.tiles[k]?.shallow >= .6) points.add(k);
      }
    }
    assert.ok([...points].some(i => w.tiles[i].terrain === 'water'));
  }
  assert.deepEqual(reachableIndices(w, w.nest), reachable);
  weather(w, 'sunny', 24);
  assert.equal(inland().length, 0);
  assert.deepEqual(w.tiles.map(t => t.terrain), ground);
  assert.equal(w.rngState, rng);
});

test('大樹は健全な成木だけ。隣接木の成長を抑え、日陰と描画範囲に反映する', () => {
  const w = createWorld();
  const [tree, other] = w.trees;
  Object.assign(tree, { growth: 1, x: 16, y: 20, vitality: .9 });
  Object.assign(other, { growth: 1, x: 20, y: 19, vitality: .9 });
  growLandmark(w, tree, { fertility: .1 }, 1, 1);
  assert.equal(tree.giant, undefined);
  const shape = t => branchTips(t)[0].y;
  const before = shape(tree), shade = treeShadeAt(tree, 21, 20);
  for (let i = 0; i < 240; i++) growLandmark(w, tree, { fertility: .8 }, .8, 1);
  assert.equal(tree.giant, 1);
  growLandmark(w, other, { fertility: .8 }, .8, 1);
  assert.equal(other.giant, undefined);
  const after = shape(tree);
  assert.ok(treeShadeAt(tree, 21, 20) > shade);
  assert.ok(after >= before * 1.9);
  assert.equal(w.diary.filter(e => e.type === 'landmark').length, 1);
});

function readyPatch() {
  const w = createWorld();
  w.tick = 600;
  w.flowers = w.flowers.slice(0, 3);
  for (const [i, flower] of w.flowers.entries()) {
    Object.assign(flower, { x: 12 - i, y: 11, kind: 1, phase: 'bud', progress: i === 2 ? .94 : .68 });
    flower.heritage.bloomTime = 'day';
    Object.assign(tileAt(w, flower.x, flower.y), { wear: 0, shade: 0, moisture: .52, fertility: 1 });
  }
  return w;
}

test('つぼみから西→東の順に実際に開花し、途中で育たなくなった株は飛ばす', () => {
  for (const dry of [false, true]) {
    const w = readyPatch();
    updateFlowers(w);
    assert.deepEqual(w.seasons.wave.ids, [2, 1, 0]);
    assert.deepEqual(w.flowers.map(f => f.phase), ['bud', 'bud', 'bloom']);
    if (dry) tileAt(w, 11, 11).moisture = 0;
    w.tick += 20;
    updateFlowers(w);
    assert.deepEqual(w.flowers.map(f => f.phase), ['bud', dry ? 'bud' : 'bloom', 'bloom']);
    w.tick += 20;
    updateFlowers(w);
    assert.equal(w.stats.flowersBloomed, dry ? 2 : 3);
    assert.equal(w.records.pending.filter(e => e.type === 'bloom').length, dry ? 2 : 3);
  }
});

test('季節の前半は当季の色を保ち、後半は次の色へ連続して移る', () => {
  assert.deepEqual([0, .25, .5, .75, 1].map(seasonBlend), [0, 0, 0, .5, 1]);
  assert.ok(seasonBlend(.6) > 0 && seasonBlend(.6) < .5);
  assert.ok(seasonBlend(.99) < 1 && seasonBlend(.99) > .99);
});
