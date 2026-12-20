import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { drawDream, drawPairedDream } from '../../src/rendering/dreams.js';
import { describeAction } from '../../src/ui/narrative.js';
import { nightHighlight } from '../../src/ui/night-watch.js';
import { chooseHighlight, startHighlights, stopHighlights } from '../../src/ui/highlights.js';

function sleepingGarden() {
  const world = createWorld();
  world.tick = 1600;
  world.weather = 'sunny';
  const { x, y } = world.nest;
  Object.assign(world.character, { x, y, action: 'sleep', intent: 'sleep', actionTicks: 12 });
  return world;
}

const figures = [1, 2].map(id => ({ id, focused: id === 1,
  bounds: { left: id * 44, top: 100, width: 44, height: 44 } }));

function paint(world, time) {
  const pixels = new Map();
  const ctx = { canvas: { width: 200, height: 200 }, save() {}, restore() {},
    fillRect(x, y, w, h) {
      assert.ok([x, y, w, h].every(Number.isInteger));
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
        const key = (y + dy) * 200 + x + dx;
        // 新しい絵が雲のふちを消さないこと。
        if (world.character.actionTicks >= 148 && !['#fffdf5', '#dbd8f7', '#635786'].includes(this.fillStyle)) {
          assert.ok(pixels.has(key));
          assert.notEqual(pixels.get(key), '#635786');
        }
        pixels.set(key, this.fillStyle);
      }
    } };
  const { dream, flowerDreamColor } = world.personality;
  if (world.characters.length === 2) drawPairedDream(ctx, world, { figures, dreamNeighborId: 2 }, time);
  else drawDream(ctx, dream, 100, 150, time, null, flowerDreamColor, world.characters[0].traits,
    world.character.actionTicks);
  return pixels;
}

test('同じ夢の中で絵と字幕が一緒に進み、どの場面から再開しても一致する', () => {
  const world = sleepingGarden();
  for (const [kind, color] of Object.entries({ butterfly: '#829cf0', play: '#f6a92f', fruit: '#e86450', flower: '#f789aa' })) {
    world.personality.dream = kind;
    const captions = new Set();
    let previous;
    for (let page = 0; page < 8; page++) {
      world.character.actionTicks = 12 + page * 136;
      const caption = describeAction(world);
      assert.match(caption, /夢/);
      captions.add(caption);
      const saved = structuredClone(world.characters);
      const still = paint(world, 0);
      assert.ok([...still.values()].includes(color));
      assert.notDeepEqual(still, previous);
      assert.notDeepEqual(paint(world, 880), still);
      const resumed = { ...saved[0], characters: saved, tick: world.tick };
      assert.deepEqual(paint(resumed, 0), still);
      assert.equal(describeAction(resumed), caption);
      assert.deepEqual(world.characters, saved);
      previous = still;
    }
    assert.equal(captions.size, 8);
  }
});

test('二人の夢は別々の入眠時刻と花色を保ち、最後に眺めた一輪だけを振り返る', () => {
  const world = sleepingGarden();
  const [first] = world.characters;
  first.character.actionTicks = 148;
  const second = structuredClone(first);
  second.id = 2;
  second.ageTicks = 400;
  second.character.actionTicks = 290;
  world.characters.push(second);
  const a = '#ff9588', b = '#9ddfff';
  Object.assign(first.personality, { dream: 'flower', flowerDreamColor: a, flowerVisits: [{ color: a, visits: 3 }] });
  Object.assign(second.personality, { dream: 'flower', flowerDreamColor: b });
  assert.match(describeAction(world), /3回眺めたさんご色の花.*2号は空色/);
  const pixels = paint(world, 0);
  const row = color => Math.floor([...pixels].find(([, c]) => c === color)[0] / 200);
  assert.ok(row(a) < row(b));
  const before = structuredClone(world);
  for (let t = 100; t < 4000; t += 320) assert.deepEqual(paint(world, t), paint(before, t));
  assert.deepEqual(world, before);
  delete first.personality.flowerDreamColor;
  assert.doesNotMatch(describeAction(world), /3回|さんご/);
  first.social.response = { kind: 'pet' };
  assert.equal(describeAction(world), '小さく寝息をたてています');
  first.social.response = null;
  first.personality.dream = null;
  assert.doesNotMatch(describeAction(world), /夢/);
});

const firefly = (id, x) => ({ id, x, y: 4, phase: 'glow', age: 80, remainingTicks: 400 });

test('自動観察では花色を映す蛍を優先し、同じ一匹を追ってから夢に戻る', () => {
  const world = sleepingGarden();
  world.trees = world.bushes = [];
  const fly = firefly(1, 25);
  world.fireflies = [firefly(0, 4), fly, firefly(2, 6)];
  tileAt(world, fly.x, fly.y).flowerGlow = { strength: .5, color: '#ff9588' };
  const camera = { actorId: 1 };
  startHighlights(camera);
  const watch = elapsed => {
    world.tick = 1600 + elapsed;
    const before = structuredClone(world);
    chooseHighlight(camera, world);
    assert.deepEqual(world, before);
    return camera.tour.shot;
  };
  assert.match(watch(0).caption, /花あかり/);
  fly.x += .25;
  assert.deepEqual(watch(35).point, { x: fly.x, y: fly.y });
  assert.equal(watch(36).key, 1);
  assert.equal(nightHighlight({ ...world, tick: 1835 }, camera.tour), null);
  assert.match(watch(236).caption, /呼び交わして/);
  world.fireflies[0].phase = 'fade';
  assert.equal(watch(237).key, 1);
  stopHighlights(camera, world);
  assert.equal(camera.actorId, 1);
  assert.equal(camera.tour, null);
});

test('登場・消灯時や雨・昼間、木の陰では、蛍を新しい観察対象にしない', () => {
  const world = sleepingGarden();
  world.bushes = [];
  world.trees = [{ x: 5, y: 6, growth: 1 }];
  world.fireflies = [firefly(1, 5), { ...firefly(2, 12), age: 0 }, { ...firefly(3, 18), remainingTicks: 20 },
    { ...firefly(4, 26), phase: 'fade' }];
  assert.equal(nightHighlight(world, {}), null);
  world.fireflies.push(firefly(5, 34));
  assert.equal(nightHighlight(world, {}).fireflyId, 5);
  assert.equal(nightHighlight({ ...world, weather: 'rain' }, {}), null);
  assert.equal(nightHighlight({ ...world, tick: 400 }, {}), null);
});
