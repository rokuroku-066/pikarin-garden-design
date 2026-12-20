import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { updateFlowers, updateGarden } from '../../src/simulation/ecology.js';
import { updateHydrology } from '../../src/simulation/hydrology.js';
import { tileAt, reachableIndices } from '../../src/simulation/spatial.js';
import { treeShadeAt } from '../../src/simulation/tree-structure.js';
import { fruitTreeGeometry } from '../../src/rendering/fruit-tree.js';
import { updateSeasons, stepOnSeasonGround, growLandmark, isSnowing, RAINBOW_TICKS } from '../../src/simulation/seasons.js';
import { drawSeasonGround, drawRainbow, drawBloomWave, drawSnowfall, drawRoofSnow, drawTreeSnow } from '../../src/rendering/seasons.js';

function weather(world, name, intervals) {
  world.weather = name;
  for (let i = 0; i < intervals; i++) {
    world.tick += 20;
    updateSeasons(world);
    updateHydrology(world);
  }
}

test('日中の雨上がりに虹が架かり、陰ると消える。夜間と雪上がりには出ない', () => {
  for (const [season, tick, rainbow] of [['spring', 400, true], ['spring', 1800, false], ['winter', 400, false]]) {
    const w = createWorld({ season });
    w.tick = tick;
    weather(w, 'rain', 1);
    assert.equal(isSnowing(w), season === 'winter');
    weather(w, 'sunny', 1);
    assert.equal(w.seasons.rainbow, rainbow ? tick + 40 : null);
    const resumed = structuredClone(w);
    weather(w, 'cloudy', 1);
    assert.equal(w.seasons.rainbow, null);
    weather(resumed, 'sunny', RAINBOW_TICKS / 20);
    assert.equal(resumed.seasons.rainbow, null);
    assert.equal(resumed.diary.filter(e => e.type === 'rainbow').length, Number(rainbow));
  }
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
  const shape = t => fruitTreeGeometry(t,
    { x: 190, y: 240, growth: 1, height: 60, width: 26, leafScale: 1, leafWidth: 26 },
    { tile: 12, offsetX: 24, offsetY: 44, pixelWidth: 500 }, t.shape, 0, 1);
  const before = shape(tree), shade = treeShadeAt(tree, 21, 20);
  for (let i = 0; i < 240; i++) growLandmark(w, tree, { fertility: .8 }, .8, 1);
  assert.equal(tree.giant, 1);
  growLandmark(w, other, { fertility: .8 }, .8, 1);
  assert.equal(other.giant, undefined);
  const after = shape(tree);
  assert.ok(treeShadeAt(tree, 21, 20) > shade);
  assert.ok(after.height >= before.height * 1.9 && after.width >= before.width * 1.9);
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

test('旧版では冬の雨、岸だけの浅瀬と一株ごとの開花を保つ', () => {
  const w = readyPatch();
  w.simulationVersion = 56;
  delete w.seasons;
  updateFlowers(w);
  assert.equal(w.stats.flowersBloomed, 0);
  w.config.season = 'winter';
  weather(w, 'rain', 50);
  assert.equal(isSnowing(w), false);
  assert.ok(!w.seasons && !w.tiles.some(t => !t.shore && t.shallow));
});

function pixels(draw) {
  const dots = [];
  draw({ save() {}, restore() {}, fillRect(...args) {
    assert.ok(args.every(Number.isInteger) && args[2] > 0 && args[3] > 0);
    dots.push([this.fillStyle, this.globalAlpha, ...args]);
  } });
  return dots;
}

test('踏んだ落ち葉、積雪、足跡、虹、開花を両画面幅で描き、再描画しても庭を変えない', () => {
  const w = createWorld({ season: 'autumn' });
  for (let i = 0; i < 30; i++) { w.tick += 20; updateGarden(w); }
  const index = w.tiles.findIndex(t => t.leafCover >= .2);
  assert.ok(index >= 0);
  const x = index % w.width, y = Math.floor(index / w.width);
  const cell = w.tiles[index];
  stepOnSeasonGround(w, { x, y });
  w.tick += 4;
  const snow = structuredClone(w);
  snow.config.season = 'winter';
  snow.weather = 'rain';
  snow.tick = 620;
  for (let i = 0; i < 30; i++) { snow.tick += 20; updateSeasons(snow); }
  stepOnSeasonGround(snow, { x, y });
  assert.ok(snow.seasons.snow > .6 && snow.tiles[index].snowStep === snow.tick);
  const patch = readyPatch();
  updateFlowers(patch);
  const sun = createWorld();
  sun.tick = 600;
  weather(sun, 'rain', 1);
  weather(sun, 'sunny', 2);
  const snapshot = structuredClone([w, snow, patch, sun]);
  for (const tile of [8, 12]) {
    const pile = time => pixels(ctx => drawSeasonGround(ctx, w, cell, x, y, tile, 15, time)?.());
    assert.notDeepEqual(pile(0), pile(1000));
    for (const draw of [
      ctx => drawSeasonGround(ctx, snow, snow.tiles[index], x, y, tile, 1, 0),
      ctx => drawSnowfall(ctx, snow, tile * 20, tile * 12, { left: 5, top: 3, right: 5, bottom: 8 }, 1, 23),
      ctx => drawTreeSnow(ctx, snow, { clusters: [{ x: 50, y: 55, rx: tile, ry: tile }] }),
      ctx => drawRoofSnow(ctx, snow, 50, 70, 33),
      ctx => drawRainbow(ctx, sun, { offsetX: 24, offsetY: 44, pixelWidth: tile * 24, pixelHeight: tile * 20 }),
      ctx => drawBloomWave(ctx, patch, patch.flowers[2], tile, 1540),
    ]) {
      const a = pixels(draw);
      assert.ok(a.length);
      assert.deepEqual(pixels(draw), a);
    }
  }
  assert.deepEqual([w, snow, patch, sun], snapshot);
  snow.config.season = 'spring';
  weather(snow, 'sunny', 50);
  assert.equal(snow.seasons.snow, 0);
});
