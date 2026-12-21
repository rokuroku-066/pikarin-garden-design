import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { tileAt } from '../../src/simulation/spatial.js';
import { gardenSceneLayout, gardenSceneViewport } from '../../src/rendering/scene-layout.js';
import { highlightCenter } from '../../src/ui/visit.js';
import { chooseHighlight, startHighlights, stopHighlights } from '../../src/ui/highlights.js';

function watchRest(action) {
  const world = createWorld();
  Object.assign(world.character, { action, intent: action, actionTicks: 100 });
  for (const id of [2, 3]) world.characters.push({ ...structuredClone(world.characters[0]), id });
  const camera = { actorId: 2 };
  startHighlights(camera);
  function watch(tick) {
    world.tick = tick;
    chooseHighlight(camera, world);
    return camera.tour.shot.key;
  }
  return { world, camera, watch };
}

test('全員が休む間は同じ姿を巡回せず、来訪者を紹介した後も同じ子へ戻る', () => {
  for (const action of ['sleep', 'shelter', 'sunbathe']) {
    const { world, watch } = watchRest(action);
    for (const tick of [100, 164, 240]) assert.equal(watch(tick), 2);
    world.outings.guest = { kind: 'frog', since: 241, x: 2, y: 2 };
    assert.equal(watch(241), 'guest');
    assert.equal(watch(269), 2);
    assert.equal(watch(333), 2);
  }
});

test('最近映した子の短い寄り道も休息に埋もれず、終了時に元の追従へ戻る', () => {
  const { world, camera, watch } = watchRest('sunbathe');
  world.simulationVersion = 51;
  const [first, second] = world.characters;
  assert.equal(watch(100), 2);
  first.character.action = 'walk';
  assert.equal(watch(101), 1);
  first.character.action = 'shelter';
  second.character.action = 'inspect';
  assert.equal(watch(104), 2);
  second.character.action = 'sleep';
  first.character.action = 'inspect';
  assert.equal(watch(110), 1);
  const before = structuredClone(world);
  assert.equal(watch(110), 1);
  stopHighlights(camera, world);
  assert.equal(camera.actorId, 2);
  assert.equal(camera.tour, null);
  assert.deepEqual(world, before);
});

test('休息中でもなでた反応や宝物の観賞に目を向ける', () => {
  const { world, watch } = watchRest('shelter');
  const [first, , third] = world.characters;
  assert.equal(watch(100), 2);
  first.social.response = { kind: 'pet', until: 112 };
  assert.equal(watch(104), 1);
  first.social.response = null;
  third.treasures.viewing = { kind: 'stone', until: 124 };
  assert.equal(watch(112), 3);
});

test('長い雨宿りでは池と別の花に短く寄り、一度見た場所や終わった開花には戻らない', () => {
  const { world, camera, watch } = watchRest('shelter');
  world.weather = 'rain';
  world.trees = world.bushes = [];
  const flower = { ...world.flowers[0], phase: 'bloom', x: 37, y: 25 };
  world.flowers = [flower];
  assert.equal(watch(10), 2);
  assert.equal(watch(169), 2);
  world.tick = 170;
  const before = structuredClone(world);
  assert.equal(watch(170), 'scenery');
  const pond = camera.tour.shot;
  assert.match(pond.caption, /雨粒/);
  assert.equal(tileAt(world, pond.point.x, pond.point.y).terrain, 'water');
  assert.equal(camera.actorId, 2);
  for (const [width, height, compact] of [[1280, 800, false], [375, 812, true]]) {
    const layout = gardenSceneLayout(world, { compact });
    const center = highlightCenter(world, layout, pond, width, height);
    const placement = center => gardenSceneViewport(layout, width, height, { watch: true, center }).placement;
    assert.notDeepEqual(placement(center), placement());
  }
  watch(170);
  assert.deepEqual(camera.tour.shot, pond);
  assert.deepEqual(world, before);
  assert.equal(watch(201), 'scenery');
  assert.equal(watch(202), 2);
  assert.equal(watch(362), 'scenery');
  assert.deepEqual(camera.tour.shot.point, { x: flower.x, y: flower.y });
  assert.match(camera.tour.shot.caption, /花/);
  flower.phase = 'seed';
  assert.equal(watch(363), 2);
  assert.equal(watch(523), 2);
});

test('晴れ・曇り・雪の休息中にも庭を映し、仲間が動き始めたらすぐに追う', () => {
  for (const weather of ['sunny', 'cloudy', 'rain']) {
    const { world, camera, watch } = watchRest('sleep');
    world.weather = weather;
    world.config.season = 'winter';
    world.trees = world.bushes = world.flowers = [];
    assert.equal(watch(1400), 2);
    assert.equal(watch(1560), 'scenery');
    assert.doesNotMatch(camera.tour.shot.caption, /雨粒/);
    world.character.action = 'walk';
    assert.equal(watch(1561), 1);
    world.character.action = 'sleep';
    assert.equal(watch(1562), 1);
    stopHighlights(camera, world);
    assert.equal(camera.actorId, 2);
  }
});

test('夜の歩行中も遊びを優先し、終わってから蛍と真夜中の月を見届ける', () => {
  const { world, camera, watch } = watchRest('sleep');
  world.trees = world.bushes = [];
  world.character.action = 'walk';
  world.characters[0].social.task = { kind: 'play' };
  world.fireflies = [{ id: 1, x: 25, y: 4, phase: 'glow', age: 80, remainingTicks: 400 }];
  assert.equal(watch(1790), 1);
  world.characters[0].social.task = null;
  assert.equal(watch(1818), 'firefly');
  assert.equal(watch(1854), 1);
  assert.equal(watch(1880), 1);
  assert.equal(watch(1890), 'moon');
  assert.equal(camera.tour.moonDay, 0);
  assert.equal(watch(1934), 1);
});
