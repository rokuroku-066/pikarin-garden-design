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
  const width = 1280, height = 800;
  const layout = gardenSceneLayout(world);
  const center = highlightCenter(world, layout, pond, width, height);
  const placement = center => gardenSceneViewport(layout, width, height, { watch: true, center }).placement;
  assert.notDeepEqual(placement(center), placement());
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

test('昼は同じ色で熟した穂を見に行き、紹介中に別の群落へ飛ばず、次は違う景色へ', () => {
  const { world, camera, watch } = watchRest('sunbathe');
  const gold = (x, y) => { tileAt(world, x, y).plume = { kind: 'gold', age: 9 }; };
  for (const x of [37, 38, 39]) gold(x, 29);
  for (const y of [25, 26, 27]) gold(33, y);
  world.seeds.push({ x: 33, y: 25 });
  assert.equal(watch(200), 2);
  world.tick = 360;
  const before = structuredClone(world);
  assert.equal(watch(360), 'scenery');
  assert.match(camera.tour.shot.caption, /金の穂/);
  assert.deepEqual(camera.tour.shot.point, { x: 38, y: 29 });
  assert.deepEqual(world, before);
  world.seeds.pop();
  gold(34, 26);
  watch(361);
  assert.deepEqual(camera.tour.shot.point, { x: 38, y: 29 });
  tileAt(world, 37, 29).plume.age = 12;
  assert.equal(watch(362), 2);
  assert.equal(watch(522), 'scenery');
  assert.notEqual(camera.tour.shot.kind, 'plumes');
});

test('夜の草の連なりを見に行き、途中が消えたり住人が活動を始めたりしたら戻る', () => {
  const { world, camera, watch } = watchRest('sleep');
  for (const x of [43, 44, 45]) tileAt(world, x, 34).lightGrass = { strength: .7, color: '#ff9588' };
  watch(1400);
  assert.equal(watch(1560), 'scenery');
  assert.equal(camera.tour.shot.kind, 'nightPath');
  assert.deepEqual(camera.tour.shot.point, { x: 44, y: 34 });
  tileAt(world, 44, 34).lightGrass.strength = .1;
  assert.equal(watch(1561), 2);
  world.character.action = 'walk';
  assert.equal(watch(1562), 1);
});

test('別の休息に移っても直近の景色を覚え、自動観察をやめると忘れる', () => {
  const { world, camera, watch } = watchRest('sleep');
  world.weather = 'rain';
  world.trees = world.bushes = world.flowers = [];
  for (const x of [37, 38, 39]) tileAt(world, x, 29).plume = { kind: 'silver', age: 9 };
  watch(1400);
  assert.equal(watch(1560), 'scenery');
  assert.equal(camera.tour.shot.kind, 'pond');
  world.character.action = 'walk';
  assert.equal(watch(1561), 1);
  world.character.action = 'sleep';
  watch(1562);
  assert.equal(watch(1722), 'scenery');
  assert.match(camera.tour.shot.caption, /銀の穂/);
  stopHighlights(camera, world);
  startHighlights(camera);
  watch(1723);
  assert.equal(watch(1883), 'scenery');
  assert.equal(camera.tour.shot.kind, 'pond');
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
