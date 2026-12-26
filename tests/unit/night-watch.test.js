import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import * as THREE from '../../src/vendor/three.module.js';
import { dreamScene } from '../../src/character/dreams.js';
import { projectGarden } from '../support/projection.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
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

test('同じ夢の中で場面と字幕が一緒に進み、どの場面から再開しても一致する', () => {
  const world = sleepingGarden();
  for (const kind of ['butterfly', 'play', 'fruit', 'flower']) {
    world.personality.dream = kind;
    const captions = new Set();
    let previous;
    for (let page = 0; page < 8; page++) {
      world.character.actionTicks = 12 + page * 136;
      const caption = describeAction(world);
      assert.match(caption, /夢/);
      captions.add(caption);
      const saved = structuredClone(world.characters);
      const scene = dreamScene(world.character.actionTicks);
      assert.notEqual(scene, previous);
      const resumed = { ...saved[0], characters: saved, tick: world.tick };
      assert.equal(dreamScene(resumed.character.actionTicks), scene);
      assert.equal(describeAction(resumed), caption);
      assert.deepEqual(world.characters, saved);
      previous = scene;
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
  const before = structuredClone(world);
  const layout = gardenSceneLayout(world);
  assert.equal(layout.dreamNeighborId, 2);
  assert.equal(gardenSceneLayout(world, { actorId: 2 }).dreamNeighborId, 1);
  assert.notEqual(dreamScene(first.character.actionTicks), dreamScene(second.character.actionTicks));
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
  const next = watch(236);
  assert.match(next.caption, /呼び交わして/);
  assert.equal(next.fireflyId, 2);
  world.fireflies.find(f => f.id === next.fireflyId).phase = 'fade';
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

test('蛍と同じ画面に仲間や寝床、岸を残し、地図端でも芯を見失わない', () => {
  const world = sleepingGarden();
  const fly = firefly(0, 18);
  fly.y = 14;
  world.fireflies = [fly];
  const layout = gardenSceneLayout(world);
  const shot = { key: 'firefly', fireflyId: fly.id, point: { x: fly.x, y: fly.y } };
  const watch = garden => projectGarden(garden, layout, { watch: true, tour: { shot } });
  const before = structuredClone(world);
  const { center, characterBounds: b, pixelWidth, pixelHeight } = watch(world);
  assert.ok(center.x < fly.x + .5 && center.x > world.character.x + .5);
  assert.ok(b.left >= 0 && b.left + b.width <= pixelWidth);
  assert.ok(b.top >= 0 && b.top + b.height <= pixelHeight);
  // 寝床のそばに仲間がいなければ、その次に岸を優先する。
  const away = structuredClone(world);
  Object.assign(away.character, { x: 35, y: 20 });
  const distant = gardenSceneLayout(away);
  const nearby = () => projectGarden(away, distant, { watch: true, tour: { shot } }).center;
  assert.ok(nearby().x < fly.x + .5);
  away.nests = [];
  away.tiles = away.tiles.map((_, i) => ({ shore: i === 14 * away.width + 21 }));
  assert.ok(nearby().x > fly.x + .5);
  for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) {
    const moving = { ...world, fireflies: [{ ...fly, x, y }] };
    const point = new THREE.Vector3(x + .5, .75, y + .5).project(watch(moving).camera);
    assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) <= 1);
  }
  assert.deepEqual(world, before);
  fly.phase = 'fade';
  assert.deepEqual(watch(world).center, projectGarden(world, layout).center);
});
