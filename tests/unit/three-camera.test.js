import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { gardenPoint, gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createCamera, mapCamera, mapLayout, projectScene, residentPositions } from '../../src/rendering/three/camera.js';
import { branchTips, createGrove, flowerTip } from '../../src/rendering/three/grove.js';
import { giftLight } from '../../src/rendering/three/light.js';
import { SHARE_LIGHT_TICKS } from '../../src/character/flower-light.js';
import { flowerLightGarden, arriveToShareLight } from '../support/flower-light-fixtures.js';

test('眠りの深さに合わせて寝顔に寄り、停止中は静止し、起床後は追従の構図へ戻る', () => {
  const world = createWorld();
  const c = world.character;
  Object.assign(c, { action: 'sleep', intent: 'sleep', actionTicks: 0 });
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0], targets: [] };
  for (const watch of [false, true]) {
    const camera = createCamera();
    const draw = (time, fraction = 0) => camera({ ...frame, time, fraction }, { watch }, 1280, 720);
    Object.assign(c, { action: 'sleep', actionTicks: 0 });
    const start = draw(0);
    assert.equal(start.distance, watch ? 7.7 : 12.3);
    c.actionTicks = 68;
    const close = draw(17);
    assert.ok(close.yaw > start.yaw + .35 && close.pitch < start.pitch && close.distance < start.distance * .85);
    const next = draw(17.1, .4);
    assert.ok(Math.abs(next.distance - close.distance) < .01 && next.distance > close.distance);
    const before = structuredClone(world);
    const matrix = next.camera.matrixWorld.clone();
    assert.deepEqual(draw(17.1, .4).camera.matrixWorld, matrix);
    const scene = projectScene({ ...frame, ...next }, 1280, 720);
    const { x, y } = scene.figures[0].screen;
    assert.ok(scene.pick(x, y).actorIds.includes(frame.focus.id));
    assert.equal(scene.sleepZoom, next.distance / start.distance);
    assert.deepEqual(world, before);
    c.actionTicks = 148;
    const far = draw(37);
    assert.ok(far.distance > close.distance && far.yaw < start.yaw && far.pitch > close.pitch);
    c.action = 'rest';
    assert.ok(Math.abs(draw(37.016).yaw - far.yaw) < .001);
    const awake = draw(41);
    assert.equal(awake.distance, start.distance);
    assert.ok(Math.abs(awake.yaw - start.yaw) < .001);
  }
});

test('睡眠中の自動移動は手動操作、風景、動きを減らす設定、最後の一歩を優先し、二人の寝顔を収める', () => {
  const world = createWorld();
  Object.assign(world.character, { action: 'sleep', intent: 'sleep', actionTicks: 68 });
  const layout = gardenSceneLayout(world);
  const focus = layout.figures[0], residents = residentPositions(world, layout);
  const frame = { world, layout, residents, focus, targets: [], time: 10 };
  const draw = (view, options) => createCamera()({ ...frame, ...options }, view, 1024, 768);
  for (const view of [{ preview: true }, { center: { x: 2, y: 1 } }, { yaw: 0 }, { pitch: .2 }, { zoom: 1 },
    { tour: { shot: { key: 'pond', point: { x: 3, y: 4 } } } }]) {
    assert.ok(!draw(view).sleepZoom);
  }
  assert.ok(!draw({}, { reduced: true }).sleepZoom);
  focus.pose = { moving: true };
  assert.ok(!draw({}).sleepZoom);
  focus.pose = null;
  const first = residents[0];
  const second = { ...first, figure: { id: 2 }, x: first.x + 2 };
  const pair = { ...frame, residents: [first, second], layout: { ...layout, dreamNeighborId: 2 } };
  const view = draw({ watch: true, right: 360, tour: { shot: { key: focus.id } } }, pair);
  assert.ok(view.sleepZoom > 1);
  const scene = projectScene({ ...pair, ...view }, 1024, 768);
  assert.equal(scene.figures.length, 2);
  for (const { bounds: b } of scene.figures) {
    assert.ok(b.left > 0 && b.left + b.width < 1024 - 360);
    assert.ok(b.top > 0 && b.top + b.height < 768);
  }
});

test('自動観察で来訪者と見守る子を映すときだけ、手前の別の子の頭を画面下へよける', () => {
  const focus = { id: 3 }, guest = { x: 12.5, y: 0, z: 9.75 };
  const child = { figure: focus, actor: { character: { action: 'rest' } }, x: 14.9, z: 12.25, size: 1 };
  const adult = { figure: { id: 2 }, x: 12.5, z: 15.5, size: 1.53 };
  const frame = { focus, residents: [child, adult], watchedGuest: guest, reduced: true, layout: {} };
  const visit = { watch: true, tour: { shot: { key: focus.id } }, elapsed: 16 };
  const camera = createCamera();
  const draw = (options = {}, scene = frame) => camera(scene, { ...visit, ...options }, 1366, 768);
  const normal = draw({}, { ...frame, residents: [child] });
  const elevated = draw();
  assert.deepEqual(elevated.center, normal.center);
  assert.ok(elevated.pitch > normal.pitch);
  const project = (p, y) => new THREE.Vector3(p.x, y, p.z).project(elevated.camera);
  assert.ok(project(adult, adult.size).y < -1);
  for (const p of [child, guest]) for (const y of [0, p.size ?? .6]) {
    const pixel = project(p, y);
    assert.ok(Math.abs(pixel.x) < .94 && Math.abs(pixel.y) < .94);
  }
  assert.equal(draw({ pitch: .38 }).pitch, .38);
  assert.equal(draw({ yaw: 0 }).pitch, normal.pitch);
  assert.equal(draw({ tour: null }).pitch, normal.pitch);
  assert.equal(draw({}, { ...frame, watchedGuest: null }).pitch, normal.pitch);
  const moving = draw({}, { ...frame, reduced: false });
  assert.ok(moving.pitch > normal.pitch && moving.pitch < elevated.pitch);
  const leaving = draw({}, { ...frame, reduced: false, watchedGuest: null });
  assert.ok(leaving.pitch > normal.pitch && leaving.pitch < moving.pitch);
  assert.equal(draw({ elapsed: 0 }, { ...frame, reduced: false, watchedGuest: null }).pitch, leaving.pitch);
  assert.equal(draw({}, { ...frame, residents: [child, { ...adult, x: 20 }] }).pitch, normal.pitch);
});

test('光分けを中断したときは光を消し、カメラだけ短く補間して戻す', () => {
  const world = arriveToShareLight(flowerLightGarden(), 'left');
  world.character.actionTicks = 12;
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0] };
  const camera = createCamera();
  const draw = (time, options) => camera({ ...frame, time, gift: giftLight(frame) },
    { watch: true, ...options }, 1280, 720);
  const close = draw(1);
  world.weather = 'rain';
  assert.equal(giftLight(frame), undefined);
  const leaving = draw(1.016);
  assert.equal(draw(1.016).distance, leaving.distance);
  const settled = draw(2);
  assert.ok(close.distance < leaving.distance && leaving.distance < settled.distance);
  assert.ok(close.yaw > leaving.yaw && leaving.yaw > settled.yaw);
  assert.ok(close.pitch < leaving.pitch && leaving.pitch < settled.pitch);
  assert.ok(Math.abs(settled.distance - 7.7) < .001 && Math.abs(settled.yaw + .18) < .001);
  for (const reduced of [false, true]) {
    world.weather = 'sunny';
    draw(3);
    world.weather = 'rain';
    frame.reduced = reduced;
    const immediate = draw(3.016, reduced ? {} : { yaw: .5 });
    assert.equal(immediate.distance, 7.7);
    assert.equal(immediate.yaw, reduced ? -.18 : .5);
  }
});

test('光分けの左右で手とつぼみが画角に入り、移動中・雨・対象の喪失・終了時は光源を消す', () => {
  for (const side of ['left', 'right']) {
    const world = arriveToShareLight(flowerLightGarden(), side);
    world.character.actionTicks = 12;
    const snapshot = structuredClone(world);
    const layout = gardenSceneLayout(world);
    const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0] };
    frame.gift = giftLight(frame);
    assert.equal(frame.gift.side, side === 'left' ? 1 : -1);
    const camera = createCamera();
    for (const [w, h] of [[1280, 720], [1024, 768], [1920, 1080]]) {
      const view = camera(frame, { watch: true }, w, h);
      for (const p of [frame.gift.origin, frame.gift.flower]) {
        const pixel = p.clone().project(view.camera);
        assert.ok(Math.abs(pixel.x) < .94 && Math.abs(pixel.y) < .94 && Math.abs(pixel.z) <= 1);
      }
      assert.ok(camera(frame, { watch: true, center: { x: 5, y: 3 } }, w, h).distance > view.distance);
      assert.equal(camera(frame, { watch: true, yaw: .75 }, w, h).yaw, .75);
    }
    assert.deepEqual(world, snapshot);
    const moving = { ...frame.focus, pose: { moving: true } };
    assert.equal(giftLight({ ...frame, focus: moving, residents: [{ ...frame.residents[0], figure: moving }] }), undefined);
    world.weather = 'rain';
    assert.equal(giftLight(frame), undefined);
    world.weather = 'sunny';
    world.character.actionTicks = SHARE_LIGHT_TICKS;
    assert.equal(giftLight(frame), undefined);
    world.character.actionTicks = 1;
    assert.ok(giftLight(frame).strength < giftLight({ ...frame, reduced: true }).strength);
    world.flowers.length = 0;
    assert.equal(giftLight(frame), undefined);
  }
});

function assertFlowerBesideResident(frame, view, flower, width, height) {
  const box = projectScene({ ...frame, ...view }, width, height).characterBounds;
  const tip = flowerTip(flower).project(view.camera);
  const px = (tip.x + 1) * width / 2;
  assert.ok(Math.abs(tip.x) < 1 && Math.abs(tip.y) < 1 && Math.abs(tip.z) < 1);
  assert.ok(box.left > 0 && box.left + box.width < width && box.top > 0 && box.top + box.height < height);
  assert.ok(px < box.left || px > box.left + box.width, '花の芯を体の横に見せる');
  assert.ok((px - width / 2) * (box.left + box.width / 2 - width / 2) < 0, '本人と対象の間に画面中央を置く');
}

test('観察では手前や左右の見ている株を体の横に映し、移動・終了・株の消失で視点を戻す', () => {
  const world = flowerLightGarden();
  const c = world.character, { x, y } = c;
  const flower = world.flowers[0];
  world.flowers.unshift({ ...flower, id: world.nextFlowerId++, x: x - 1, y: y + 2 });
  Object.assign(c, { action: 'inspect', intent: 'inspect', target: { x, y }, actionTicks: 10,
    inspectKind: 'flower', inspectFlowerId: flower.id });
  const width = 1280, height = 720;
  const follow = createCamera();
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0],
    targets: [], time: 1, reduced: true };
  const watch = (options = {}) => follow(frame, { watch: true, ...options }, width, height);
  const baseline = watch({ tour: true });
  // 同じ表示時刻で切り替え、動きを減らす設定で前の構図が残らないことも確かめる。
  for (const [dx, dy] of [[0, 1], [-3, 0], [3, 0]]) {
    Object.assign(flower, { x: x + dx, y: y + dy });
    const before = structuredClone(world);
    assertFlowerBesideResident(frame, watch(), flower, width, height);
    assert.deepEqual(world, before);
  }
  assert.equal(watch({ yaw: .4 }).yaw, .4);
  frame.focus.pose = { moving: true };
  assert.deepEqual(watch().center, baseline.center);
  frame.focus.pose = null;
  c.action = 'rest';
  assert.deepEqual(watch().center, baseline.center);
  c.action = 'inspect';
  world.flowers.pop();
  assert.deepEqual(watch().center, baseline.center);
});

test('雨宿りで真後ろの花を見る間だけ観察で横に回り、通常視点と手動の角度を保つ', () => {
  const world = flowerLightGarden({ phase: 'bloom' });
  const { x, y } = world.character;
  Object.assign(world.flowers[0], { x, y: y - 2 });
  Object.assign(world.character, { action: 'shelter', intent: 'shelter', target: { x, y }, actionTicks: 25 });
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0],
    targets: [], time: 1 };
  const width = 1280, height = 720;
  const baseline = createCamera();
  const normal = baseline(frame, {}, width, height);
  const watch = baseline(frame, { watch: true }, width, height);
  world.weather = 'rain';
  const before = structuredClone(world);
  const follow = createCamera();
  const view = follow(frame, { watch: true }, width, height);
  assertFlowerBesideResident(frame, view, world.flowers[0], width, height);
  assert.equal(baseline(frame, { watch: true, yaw: .4 }, width, height).yaw, .4);
  assert.equal(baseline(frame, {}, width, height).yaw, normal.yaw);
  assert.deepEqual(world, before);
  world.weather = 'sunny';
  const restored = follow({ ...frame, reduced: true }, { watch: true }, width, height);
  assert.equal(restored.yaw, watch.yaw);
  assert.equal(restored.pitch, watch.pitch);
});

test('雨宿りでは幹と南の花をよけ、雨がやんでも歩き出すまでは足元を保つ', () => {
  const world = createWorld();
  const c = world.character;
  const { x, y } = c;
  Object.assign(world.trees[0], { x, y, growth: 1 });
  world.flowers = [{ ...world.flowers[0], x, y: y + 1 }];
  Object.assign(c, { action: 'shelter', intent: 'shelter', target: { x, y } });
  world.weather = 'rain';
  const before = structuredClone(world);
  const layout = gardenSceneLayout(world);
  const still = residentPositions(world, layout);
  const root = new THREE.Vector2(x + .5, y + .5);
  const foot = r => new THREE.Vector2(r.x, r.z);
  assert.ok(foot(still[0]).distanceTo(root) > .9);
  assert.ok(foot(still[0]).distanceTo(new THREE.Vector2(x + .5, y + 1.5)) > .9);
  const map = mapLayout(world, layout, {});
  assert.equal(map.figures[0].point.x, still[0].x * layout.tile);
  assert.equal(map.figures[0].point.y, still[0].z * layout.tile);
  assert.deepEqual(world, before);
  world.weather = 'sunny';
  Object.assign(c, { action: 'rest', intent: null, target: null });
  let previous = layout;
  for (const elapsed of [16, 500, 0]) {
    previous = gardenSceneLayout(world, { previous, elapsed });
    assert.deepEqual(foot(residentPositions(world, previous)[0]), foot(still[0]));
    assert.deepEqual(mapLayout(world, previous, {}).figures[0].point, map.figures[0].point);
  }
  Object.assign(c, { y: y + 1, previousX: x, previousY: y });
  let last = foot(still[0]);
  for (let i = 0; i <= 45; i++) {
    const pose = { x, y: y + i / 45, moving: i < 45, facing: 'front' };
    previous = gardenSceneLayout(world, { pose, previous, elapsed: 16 });
    const next = foot(residentPositions(world, previous)[0]);
    assert.ok(next.distanceTo(last) < .08);
    assert.ok(next.distanceTo(root) > .9);
    last = next;
  }
  assert.deepEqual(last, new THREE.Vector2(x + .5, y + 1.5));
});

test('実を採るときは幹の脇の陸に立ち、木の生長、採取の中断や木の消失でも足元を保つ', () => {
  for (const [intent, side] of [['forage', 1], ['stockForage', -1]]) {
    const world = createWorld(), c = world.character;
    const { x, y } = c;
    Object.assign(c, { action: intent, intent, target: { x, y } });
    Object.assign(world.trees[0], { x, y, growth: 1, fruit: 2 });
    world.flowers.length = 0;
    world.tiles[y * world.width + x + side].terrain = 'land';
    world.tiles[y * world.width + x - side].terrain = 'water';
    const before = structuredClone(world);
    const layout = gardenSceneLayout(world);
    const picking = residentPositions(world, layout);
    const gap = r => (r.x - x - .5) * side;
    assert.ok(gap(picking[0]) > .9);
    assert.equal(mapLayout(world, layout, {}).figures[0].point.x, picking[0].x * layout.tile);
    assert.deepEqual(world, before);
    world.trees[0].growth = .75;
    const resized = gardenSceneLayout(world, { previous: layout, elapsed: 500 });
    assert.equal(gap(residentPositions(world, resized)[0]), gap(picking[0]));
    if (intent === 'forage') Object.assign(c, { action: 'rest', intent: null, target: null });
    else world.trees.shift();
    const after = gardenSceneLayout(world, { previous: resized, elapsed: 500 });
    const [rest] = residentPositions(world, after);
    assert.equal(rest.fruitTree, undefined);
    assert.deepEqual([rest.x, rest.z], [picking[0].x, picking[0].z]);
  }
});

test('幹の真上で雨宿りや採果に切り替えるときは、採果の対象を保ちつつ足元をずらさない', () => {
  const world = createWorld(), c = world.character;
  const { x, y } = c;
  const tree = Object.assign(world.trees[0], { x, y, growth: 1, fruit: 2 });
  let previous = gardenSceneLayout(world);
  const grove = createGrove(new THREE.Scene()), camera = createCamera();
  for (const intent of ['shelter', 'forage', 'stockForage']) {
    Object.assign(c, { action: intent, intent, target: { x, y } });
    const before = structuredClone(world);
    const layout = gardenSceneLayout(world, { previous, elapsed: 250 });
    const residents = residentPositions(world, layout);
    const [r] = residents;
    assert.deepEqual([r.x, r.z], [x + .5, y + .5]);
    assert.equal(r.fruitTree, intent === 'shelter' ? undefined : tree);
    const frame = { world, layout, residents, focus: r.figure, targets: [] };
    Object.assign(frame, camera(frame, { watch: true }, 1280, 720));
    assert.ok(!grove.update(frame).visible(tree));
    assert.deepEqual(world, before);
    previous = layout;
  }
  grove.dispose();
});

test('採果の観察では距離を保ち、普通の成木は枝を見上げ、大樹はぴかりんを中心に映す', () => {
  const world = createWorld(), tree = world.trees[0];
  tree.growth = 1;
  const { x, y } = tree;
  Object.assign(world.character, { x, y, previousX: x + 1, previousY: y,
    action: 'forage', intent: 'forage', target: { x, y }, path: [] });
  const layout = gardenSceneLayout(world), residents = residentPositions(world, layout);
  const [subject] = residents;
  const frame = { world, layout, residents, focus: subject.figure, reduced: true, time: 1 };
  const camera = createCamera();
  const watch = options => camera(frame, { watch: true, ...options }, 1280, 720);
  frame.focus.pose = { moving: true };
  const normal = watch();
  const position = normal.camera.position.clone();
  frame.focus.pose = null;
  const heights = [];
  for (const giant of [0, .5, 1]) {
    tree.giant = giant;
    const before = structuredClone(world);
    const view = watch();
    assert.equal(view.distance, normal.distance);
    assert.equal(view.yaw, normal.yaw);
    assert.equal(view.pitch, normal.pitch);
    heights.push(view.camera.position.y);
    const foot = new THREE.Vector3(subject.x, 0, subject.z);
    for (const p of giant === 0 ? [foot, ...branchTips(tree)] : [foot]) {
      const pixel = p.project(view.camera);
      assert.ok(Math.abs(pixel.x) < .95 && Math.abs(pixel.y) < .95);
    }
    if (giant === 1) assert.deepEqual(view.camera.position, position);
    assert.deepEqual(world, before);
  }
  assert.ok(heights[0] > heights[1] && heights[1] > heights[2]);
  tree.giant = 0;
  assert.equal(watch({ yaw: .5 }).camera.position.y, position.y);
  frame.reduced = false;
  frame.time++;
  const picking = watch().camera.position.y;
  subject.fruitTree = undefined;
  frame.time += .1;
  const leaving = watch().camera.position.y;
  assert.ok(position.y < leaving && leaving < picking);
  frame.reduced = true;
  assert.equal(watch().camera.position.y, position.y);
});

test('採果は入ってきた側に立ち、実を持って出発するまで足元と木を保つ', () => {
  for (const [intent, dx, dz] of [['forage', -1, 0], ['stockForage', 1, 0], ['forage', 0, -1], ['stockForage', 0, 1]]) {
    const world = createWorld(), c = world.character, { x, y } = c;
    const tree = Object.assign(world.trees[0], { x, y, growth: 1, fruit: 2 });
    Object.assign(c, { previousX: x + dx, previousY: y + dz, action: intent, intent, target: { x, y }, path: [] });
    const grove = createGrove(new THREE.Scene()), camera = createCamera();
    let layout, residents;
    function draw(t, moving) {
      const pose = { x: x + t * dx, y: y + t * dz, moving };
      layout = gardenSceneLayout(world, { pose, previous: layout, elapsed: 16 });
      residents = residentPositions(world, layout);
      const [r] = residents;
      assert.ok(Math.hypot(r.x - x - .5, r.z - y - .5) > .9, '足元が幹を横切らない');
      const map = mapLayout(world, layout, {}).figures[0];
      assert.equal(map.point.x, r.x * layout.tile);
      assert.equal(map.point.y, r.z * layout.tile);
      return new THREE.Vector2(r.x, r.z);
    }
    let last = draw(1, true);
    for (let i = 1; i <= 45; i++) {
      const next = draw(1 - i / 45, i < 45);
      assert.ok(next.distanceTo(last) < .025);
      last = next;
    }
    assert.equal(residents[0].fruitTree, tree);
    assert.ok((last.x - x - .5) * dx + (last.y - y - .5) * dz > .7);
    const next = { x: x - dx, y: y - dz };
    Object.assign(c, { carrying: 'fruit', carryingFrom: { x, y }, action: 'walk',
      intent: intent === 'forage' ? 'carry' : 'storeFruit', path: [next], target: next });
    assert.deepEqual(draw(0, false), last);
    assert.equal(residents[0].fruitTree, undefined);
    const frame = { world, layout, residents, focus: layout.figures[0], targets: [] };
    Object.assign(frame, camera(frame, { watch: true, yaw: Math.atan2(x + .5 - last.x, y + .5 - last.y) }, 1280, 720));
    grove.update(frame);
    assert.ok(frame.targets.some(t => t.tile.x === x && t.tile.y === y), '実を持っても木を消さない');
    Object.assign(c, { ...next, previousX: x, previousY: y, path: [] });
    const before = structuredClone(world);
    for (let i = 0; i <= 45; i++) {
      const leaving = draw(-i / 45, i < 45);
      assert.ok(leaving.distanceTo(last) < .08);
      last = leaving;
    }
    assert.deepEqual(last, new THREE.Vector2(next.x + .5, next.y + .5));
    assert.deepEqual(world, before);
    grove.dispose();
  }
});

test('庭の四隅で視点を回し、パネルを開いても表示した子・花・土地を選べる', () => {
  const world = createWorld();
  const follow = createCamera();
  const width = 1366, height = 768;
  for (const x of [0, 47]) for (const y of [0, 35]) {
    Object.assign(world.character, { x, y });
    const before = structuredClone(world);
    const layout = gardenSceneLayout(world);
    const residents = residentPositions(world, layout);
    const tile = { x: x ? x - 3 : 3, y };
    const target = { x: tile.x + .5, y: .55, z: tile.y + .5, radius: .22, tile };
    for (const yaw of [-Math.PI, -1.4, .08, 1.3]) for (const right of [0, 345]) {
      const frame = { layout, world, residents, focus: residents[0].figure, targets: [target] };
      Object.assign(frame, follow(frame, { yaw, right, zoom: .91 }, width, height));
      const view = projectScene(frame, width, height);
      const box = view.characterBounds;
      const px = box.left + box.width / 2, py = box.top + box.height / 2;
      assert.ok(px > 0 && px < width - right && py > 0 && py < height);
      assert.deepEqual(view.pick(px, py).actorIds, [world.characters[0].id]);
      const p = new THREE.Vector3(target.x, target.y, target.z).project(frame.camera);
      assert.deepEqual(view.pick((1 + p.x) * width / 2, (1 - p.y) * height / 2).tile, tile);
      // 真後ろのマスが体に隠れる角度でも、地面自体が見える距離を使う。
      const land = { x, y: y ? y - 4 : 4 };
      const b = view.tileBox(land);
      assert.deepEqual(view.pick((b.left + b.right) / 2, (b.top + b.bottom) / 2).tile, land);
      const pan = view.pan(9000, -8000);
      assert.ok(pan.x >= 0 && pan.x < world.width && pan.y >= 0 && pan.y < world.height);
    }
    assert.deepEqual(world, before);
  }
});

test('住人以外を押した時にだけ対象を調べ、表示時に一番手前だった株を選ぶ', () => {
  const camera = new THREE.PerspectiveCamera(45, 1, .1, 100);
  camera.position.set(5, 1, 15);
  camera.updateMatrixWorld();
  const target = z => ({ x: 5, y: 1, z, radius: .2, tile: { x: 5, y: z } });
  const near = target(8);
  let reads = 0;
  const targets = [target(5), near, { ...near, tile: { x: 6, y: 8 } }, target(12)];
  Object.defineProperty(near, 'x', { get() { reads++; return 5; } });
  const residents = [{ figure: { id: 1 }, actor: { character: { x: 3, y: 5 } }, x: 3, z: 5, size: 2 }];
  const layout = { width: 48, height: 36 };
  const view = projectScene({ camera, layout, residents, targets, distance: 10 }, 800, 800);
  const { x, y } = view.figures[0].screen;
  assert.deepEqual(view.pick(x, y).actorIds, [1]);
  assert.equal(reads, 0);
  const ground = view.pick(620, 590);
  assert.ok(ground.tile);
  camera.position.x += 3;
  camera.updateMatrixWorld();
  assert.deepEqual(view.pick(620, 590), ground);
  assert.equal(view.pick(400, 400).tile, near.tile);
  assert.ok(reads > 0);
});

test('全景と写真は東西南北と余白を合わせ、群れの印の真下を選択できる', () => {
  const world = createWorld();
  const layout = gardenSceneLayout(world);
  const { tile, pixelWidth: width, pixelHeight: height, offsetX, offsetY } = layout;
  const rect = { left: 0, top: 0, width, height };
  const view = mapLayout(world, layout, rect);
  const camera = mapCamera(layout);
  for (const [x, z] of [[0, 0], [world.width, world.height], [15.5, 14.5]]) {
    const p = new THREE.Vector3(x, .5, z).project(camera);
    assert.ok(Math.abs((p.x + 1) * width / 2 - (offsetX + x * tile)) < .0001);
    assert.ok(Math.abs((1 - p.y) * height / 2 - (offsetY + z * tile)) < .0001);
  }
  const { point, id } = view.figures[0];
  assert.deepEqual(gardenPoint(view, rect, point.x + offsetX, point.y + offsetY).actorIds, [id]);
});
