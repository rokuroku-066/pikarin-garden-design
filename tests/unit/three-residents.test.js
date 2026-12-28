import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { stepToFirstBirth } from '../support/story-garden.js';
import { BIRTH_TICKS, WATCH_TICKS } from '../../src/character/birth.js';
import { rememberFlower } from '../../src/character/flower-memory.js';
import { RESPONSE_TICKS, socialAction } from '../../src/character/social.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { birthView, createCamera, mapCamera, residentPositions } from '../../src/rendering/three/camera.js';
import { createLight } from '../../src/rendering/three/light.js';
import { nestPillow, pillowContact } from '../../src/rendering/three/homes.js';
import { createResidents } from '../../src/rendering/three/residents.js';

// WebGLを立ち上げずに実際のモデルと表示位置を検査する。
function garden(t) {
  const world = createWorld();
  const scene = new THREE.Scene();
  const residents = createResidents(scene);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(world.character.x, 3, world.character.y + 5);
  const part = name => scene.getObjectByName(name);
  function draw({ time = 1, pose, map = false, day = 1, reduced = false, fraction = 0, guest, figure } = {}) {
    const layout = gardenSceneLayout(world, { pose });
    if (figure) Object.assign(layout.figures[0], figure);
    const positions = residentPositions(world, layout);
    residents.update({ world, layout, camera: map ? mapCamera(layout) : camera, time, day, reduced, fraction, guest,
      focus: layout.figures[0], center: positions[0], residents: positions, range: 30 });
    scene.updateMatrixWorld();
    const matrices = [];
    scene.traverseVisible(object => {
      const values = object.matrixWorld.toArray();
      assert.ok(values.every(Number.isFinite), object.name);
      matrices.push(values);
    });
    return matrices;
  }
  t.after(() => {
    residents.dispose();
    assert.equal(scene.children.length, 0);
  });
  return { world, draw, part };
}

test('雨宿りで奥の花を見終えたら、身震いや休み直しを挟んでも顔と花びらが見える', t => {
  const { world, draw, part } = garden(t);
  const c = world.character, { x, y } = c;
  world.weather = 'rain';
  world.flowers = [{ x, y: y - 2, phase: 'bloom', vitality: 1 }];
  world.bushes = [];
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', puddle: 0 });
  world.treasures.carrying = { kind: 'petal', color: '#ffb661' };
  Object.assign(c, { action: 'shelter', intent: 'shelter', target: { x, y }, facing: 'back', wetness: .5 });
  const face = () => part('head').getWorldDirection(new THREE.Vector3());
  function shelter(tick, options = {}) {
    world.tick = tick;
    c.actionTicks = tick % 180;
    return draw({ time: (tick + (options.fraction ?? 0)) / 4, ...options });
  }
  shelter(43, { fraction: .8 });
  assert.ok(face().z < -.95);
  const feet = part('pikarin-1').position.clone();
  const turning = shelter(44);
  assert.ok(face().x < -.1 && face().z < 0);
  shelter(44, { map: true, reduced: true, time: 0 });
  assert.deepEqual(shelter(44), turning);
  for (const tick of [48, 68, 83, 179, 180]) {
    shelter(tick);
    assert.ok(face().z > .5 && face().x < 0, String(tick));
    assert.deepEqual(part('pikarin-1').position, feet);
    const petal = part('prop-petal');
    assert.ok(petal.visible && petal.getWorldPosition(new THREE.Vector3()).z > feet.z);
  }
  const before = structuredClone(world);
  draw({ reduced: true, time: 0 });
  assert.ok(face().z > .5);
  assert.deepEqual(world, before);
});

test('雨上がりの水滴払いと足元の小枝拾いは斜め前を向き、葉を採るときは奥の木を向く', t => {
  const { world, draw, part } = garden(t);
  const c = world.character, { x, y } = c;
  const face = () => part('head').getWorldDirection(new THREE.Vector3());
  Object.assign(c, { action: 'shake', intent: 'shake', target: { x, y }, facing: 'back', actionTicks: 4 });
  draw();
  assert.ok(face().z > .5);
  Object.assign(c, { action: 'gather', intent: 'gather', materialKind: 'twig' });
  draw({ time: 2 });
  assert.ok(face().z > .5);
  Object.assign(c, { gatherSource: 'tree', materialKind: 'leaf', gatherTarget: { x, y: y - 1 } });
  draw({ time: 3 });
  assert.ok(face().z < -.9);
});

test('探索や日光浴で立ち止まると斜め前を向き、歩行や小鳥の見送りではその向きを優先する', t => {
  const { world, draw, part } = garden(t);
  const c = world.character, x = 0, y = c.y;
  Object.assign(c, { x, facing: 'back', target: { x, y }, actionTicks: 7 });
  let time = 0;
  const facing = pose => {
    draw({ time: ++time, pose });
    return part('head').getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  };
  assert.ok(facing({ x, y: y + .2, moving: true, facing: 'back' }).z < -.95);
  const idle = facing();
  assert.ok(idle.z > .5 && idle.x > 0);
  world.bird = { phase: 'carry', watchUntil: world.tick + 4 };
  assert.ok(facing().z < -.95);
  world.bird = null;
  world.treasures.carrying = { kind: 'stone' };
  c.action = c.intent = 'sunbathe';
  assert.ok(facing().z > .5);
  c.facing = 'right';
  assert.ok(facing().x > .9);
});

test('にらめっこは到着後の相手を向き、相手が去ったら元の向きに戻る', t => {
  const { world, draw, part } = garden(t);
  const c = world.character;
  Object.assign(c, { action: 'explore', facing: 'right' });
  world.outings.guest = { kind: 'squirrel', x: c.x - 1, y: c.y - 1, since: 0 };
  const trip = { kind: 'squirrel', id: 1, since: 0, arrived: 0 };
  world.outings.trips.push(trip);
  const guest = { x: c.x - .25, eyeY: .62, z: c.y - .5 };
  const facing = () => part('head').getWorldDirection(new THREE.Vector3());
  draw({ guest, pose: { x: c.x - .5, y: c.y, facing: 'right', moving: true } });
  assert.ok(facing().x > .9);
  for (const time of [2, 3]) {
    draw({ guest, time });
    const look = facing().setY(0).normalize();
    const toward = new THREE.Vector3(guest.x, 0, guest.z).sub(part('pikarin-1').position).setY(0).normalize();
    assert.ok(look.dot(toward) > .999);
    guest.z += 1.5;
  }
  world.outings.guest = null;
  world.outings.trips.length = 0;
  draw({ time: 4 });
  assert.ok(facing().x > .9);
});

test('親のしぐさを目撃した子は食事中の向きを保ち、手ぶらの見回しでは親を向く', t => {
  const { world, draw, part } = garden(t);
  const actor = world.characters[0];
  const parent = { ...structuredClone(actor), id: 2 };
  parent.character.x -= 2;
  world.characters.push(parent);
  actor.parents = [2];
  Object.assign(actor.character, { action: 'eat', carrying: 'fruit', facing: 'front' });
  parent.personality.gesture = { kind: 'pillow', tick: world.tick };
  actor.personality.familyHabits = { pillow: { parentId: 2, seenTick: world.tick } };
  draw();
  assert.equal(part('pikarin-1').rotation.y, 0);
  assert.ok(part('prop-fruit').visible);
  Object.assign(actor.character, { action: 'explore', carrying: null });
  draw({ time: 2 });
  assert.ok(Math.sin(part('pikarin-1').rotation.y) < -.99);
});

test('親子の手と光が一緒に上がり、動きを減らすと日光浴・挨拶・ばんざいの姿勢を保つ', t => {
  const { draw, part } = garden(t);
  function hands(kind, lift, reduced) {
    draw({ figure: { [kind]: { lift, right: true } }, reduced, time: reduced ? 0 : 1 });
    return ['arm-l', 'arm-r'].map(n => part(n).position.clone());
  }
  const open = hands('familySunbath', 0, false);
  const low = part('prop-habit').position.y;
  const held = hands('familySunbath', 1, false);
  assert.ok(open[0].distanceTo(open[1]) > held[0].distanceTo(held[1]) + .2);
  assert.ok(part('prop-habit').position.y > low);
  for (const kind of ['familySunbath', 'wave', 'approach']) {
    const first = hands(kind, .02, true);
    assert.ok(!part('eye-r').visible);
    assert.deepEqual(first, hands(kind, .91, true));
    if (kind === 'familySunbath') assert.deepEqual(first, held);
    else assert.ok(first[1].y > .6);
  }
});

test('枕を二度たたく手が小さな枕の上面まで届き、睡眠中の癖の光も消し忘れない', t => {
  const { world, draw, part } = garden(t);
  const { nest } = world;
  nest.leaves = 1;
  nest.furnishings.pillow = .072;
  Object.assign(world.character, { x: nest.x, y: nest.y, action: 'sleep', light: 70 });
  world.personality.gesture = { kind: 'pillow', tick: 0, double: true };
  const { center, height, width } = nestPillow(nest);
  for (const x of [center.x - 1.2, center.x, center.x + 1.2]) {
    const p = pillowContact(nest, x, 1.65);
    assert.ok(Math.abs((p.x - center.x) ** 2 / width ** 2 + (p.y - center.y) ** 2 / height ** 2 - 1) < 1e-8);
    assert.ok(Math.abs(p.x - x) < .5);
  }
  for (const tick of [2, 4, 6]) {
    world.tick = tick;
    draw({ time: tick / 4 });
    const actor = part('pikarin-1');
    const d = part('arm-l').worldToLocal(pillowContact(nest, actor.position.x, actor.scale.x)).length();
    if (tick === 4) assert.ok(d > 1);
    else {
      assert.ok(d < 1);
      assert.ok(part('prop-habit').visible && part('prop-habit').scale.x > .5);
    }
  }
  world.personality.gesture = null;
  draw();
  assert.ok(!part('prop-habit').visible);
});

test('足元をのぞいた顔は下を向いてから戻り、枕作りの後半にも手が動く', t => {
  const { world, draw, part } = garden(t);
  // 標準のたねで1号が4 tick目に選んだ探索先に着くと、足元をのぞく。
  const c = world.character;
  Object.assign(c, { target: { x: c.x, y: c.y }, lastDecisionTick: 4 });
  function tilt(actionTicks) {
    c.actionTicks = actionTicks;
    world.tick = c.lastDecisionTick + actionTicks;
    draw();
    return part('head').rotation.x;
  }
  const start = tilt(3), down = tilt(7), end = tilt(11);
  assert.ok(down > .3 && down > start + .35 && down > end + .35);
  world.character.action = 'nestWork';
  function hand(actionTicks, fraction) {
    world.character.actionTicks = actionTicks;
    draw({ fraction });
    return part('arm-l').position.y;
  }
  assert.ok(hand(12, 0) < hand(18, 0));
  assert.ok(hand(18, 0) < hand(18, .5));
  assert.ok(hand(18, .5) < hand(23, 0));
});

for (const action of ['sleep', 'warmByFire', 'eat']) {
  test(action + 'に入るとき、停止・撮影を挟んでも姿勢を滑らかにつなぐ', t => {
    const { world, draw, part } = garden(t);
    const c = world.character;
    if (action === 'eat') c.carrying = 'fruit';
    if (action === 'warmByFire') world.campfire = { x: c.x, y: c.y + 2, litTick: 0 };
    const position = () => action === 'eat' ? part('prop-fruit').position.y : part('foot-l').position.z;
    draw();
    const start = position();
    c.action = action;
    world.tick++;
    draw({ time: 1.02 });
    assert.ok(Math.abs(position() - start) < 1e-9);
    const intermediate = { time: 1.2, fraction: .72 };
    const matrices = draw(intermediate);
    const halfway = position();
    draw({ map: true, reduced: true, time: 0 });
    assert.deepEqual(draw(intermediate), matrices);
    world.tick++;
    draw({ time: 1.45, fraction: .72 });
    const end = position();
    assert.ok(Math.abs(start - end) > .2);
    assert.ok((start - halfway) * (end - halfway) < 0);
    draw({ time: 0, reduced: true });
    assert.equal(position(), end);
  });
}

test('得意顔も眠気も左右の目がそろい、眠いときは立ったままゆっくりうなずく', t => {
  const { world, draw, part } = garden(t);
  function eyes(time, reduced = false) {
    draw({ time, reduced });
    const left = part('eye-l'), right = part('eye-r');
    assert.equal(left.visible, right.visible);
    assert.deepEqual(left.scale, right.scale);
    return left.visible;
  }
  assert.ok(eyes(.2));
  const radius = part('eye-l').scale.y;
  const upright = part('head').rotation.x;
  const feet = part('foot-l').position.clone();
  world.personality.feeling = { kind: 'proud' };
  assert.ok(eyes(.2));
  assert.ok(part('head').rotation.x < upright);
  assert.ok(!eyes(4), 'まばたきは両目同時');
  world.personality.feeling = null;
  world.character.energy = 12;
  assert.ok(eyes(.2));
  assert.equal(part('eye-l').scale.y, radius);
  assert.ok(!eyes(1.5) && !eyes(2.5));
  assert.ok(part('head').rotation.x > upright + .16);
  assert.deepEqual(part('foot-l').position, feet);
  assert.ok(eyes(3.8));
  assert.ok(!eyes(0, true));
  world.character.energy = 60;
  assert.ok(eyes(0, true));
});

test('滑るとその場で両手を広げ、尻もちをついてから前傾して起き上がる', t => {
  const { world, draw, part } = garden(t);
  const c = world.character, { x, y } = c;
  const to = { x, y: y + 1 };
  Object.assign(c, { action: 'walk', path: [to] });
  world.outings.pauses.push({ kind: 'slip', id: 1, since: 0, from: { x, y }, to });
  function at(age, options = {}) {
    world.tick = Math.floor(age);
    return draw({ time: age / 4, fraction: age - world.tick, ...options });
  }
  at(0);
  const root = part('pikarin-1'), head = part('head'), foot = part('foot-l'), arm = part('arm-r');
  const anchor = root.position.clone(), upright = head.position.y;
  const standing = foot.position.clone(), relaxed = arm.position.clone();
  at(1.9);
  assert.ok(arm.position.x > relaxed.x && arm.position.y > relaxed.y);
  const impact = at(2.65);
  assert.ok(!part('eye-l').visible && !part('eye-r').visible);
  assert.ok(foot.position.y > standing.y + .1 && foot.position.z > .38);
  assert.ok(head.position.y < upright - .13 && head.scale.y > .35);
  const before = structuredClone(world);
  at(2.65, { map: true, reduced: true, time: 0 });
  assert.deepEqual(at(2.65), impact);
  assert.deepEqual(world, before);
  at(4);
  const seated = head.position.y;
  assert.ok(foot.position.z > .35 && foot.position.y < .14 && arm.position.y < relaxed.y);
  at(6.25);
  assert.ok(head.rotation.x > 0 && head.position.y > seated && head.position.y < upright);
  at(7.9);
  assert.deepEqual(foot.position, standing);
  assert.deepEqual(arm.position, relaxed);
  assert.deepEqual(root.position, anchor);
  const still = at(1, { reduced: true, time: 0 });
  assert.ok(foot.position.z > .35);
  assert.deepEqual(at(4, { reduced: true, time: 0 }), still);
  world.outings.pauses.length = 0;
  at(4);
  assert.deepEqual(foot.position, standing);
  assert.deepEqual(arm.position, relaxed);
});

test('3Dの住人は目を閉じて伏せ、眠っている間は呼吸しても足元を動かさない', t => {
  const { world, draw, part } = garden(t);
  draw();
  const anchor = part('pikarin-1').position.clone();
  const height = part('head').scale.y;
  assert.ok(part('eye-l').visible);
  world.character.action = 'sleep';
  draw();
  const sleepHeight = part('head').scale.y;
  assert.ok(sleepHeight < height);
  assert.equal(part('eye-l').visible, false);
  assert.equal(part('eye-r').visible, false);
  assert.ok(part('foot-r').position.z < 0);
  draw({ time: 2 });
  assert.notEqual(part('head').scale.y, sleepHeight);
  assert.deepEqual(part('pikarin-1').position, anchor);
});

test('両手から集めた光が子に変わり、親は笑って手を上げてから子を見守る', t => {
  const world = stepToFirstBirth(createWorld());
  const scene = new THREE.Scene(), models = createResidents(scene), light = createLight(scene);
  t.after(() => models.dispose());
  const follow = createCamera();
  const part = name => scene.getObjectByName(name);
  const [a, b] = world.population.birth.parents.map(id => 'pikarin-' + id);
  let layout;
  function draw(reduced = false) {
    const snapshot = structuredClone(world);
    layout = gardenSceneLayout(world, { previous: layout, elapsed: 250 });
    const residents = residentPositions(world, layout);
    const frame = { world, layout, residents, reduced, focus: residents.find(r => r.figure.focused).figure,
      day: .35, time: reduced ? 0 : 1, grove: { lanterns: [] } };
    frame.birth = birthView(frame);
    Object.assign(frame, follow(frame, { watch: true }, 1280, 720));
    models.update(frame);
    light(frame);
    for (const r of [...residents, ...(frame.birth ? [frame.birth.target] : [])]) {
      const p = new THREE.Vector3(r.x, .6, r.z).project(frame.camera);
      assert.ok(Math.abs(p.x) < .95 && Math.abs(p.y) < .95);
    }
    assert.equal(follow(frame, { watch: true, yaw: .8 }, 1280, 720).yaw, .8);
    assert.deepEqual(world, snapshot);
    return frame.birth;
  }
  assert.equal(draw().hands.length, 2);
  const orb = part('birth-light');
  const start = orb.scale.x;
  stepWorld(world, BIRTH_TICKS - 1);
  draw();
  assert.ok(orb.visible && orb.scale.x > start);
  const hands = () => [a, b].flatMap(name => ['arm-l', 'arm-r'].map(key => part(name).getObjectByName(key).position.y));
  const gathering = hands();
  stepWorld(world);
  const child = draw().target;
  assert.equal(orb.visible, false);
  assert.ok(Math.hypot(child.x - orb.position.x, child.z - orb.position.z) < .1);
  stepWorld(world, 5);
  draw(true);
  const raised = hands();
  assert.ok(raised.every((y, i) => y > gathering[i]));
  for (const parent of [a, b]) {
    assert.equal(part(parent).getObjectByName('eye-l').visible, false);
    assert.ok(part(parent).getObjectByName('prop-welcome').visible);
  }
  stepWorld(world, WATCH_TICKS - 6);
  const { target } = draw();
  assert.ok(hands().every((y, i) => y < raised[i]));
  for (const parent of [a, b]) {
    const local = part(parent).worldToLocal(new THREE.Vector3(target.x, 0, target.z));
    assert.ok(Math.abs(local.x) < .01 && local.z > 0);
    assert.equal(part(parent).getObjectByName('prop-welcome').visible, false);
  }
  stepWorld(world);
  assert.equal(draw(), undefined);
  assert.equal(orb.visible, false);
});

test('なでられると両手を上げ、実を運ぶ間は手元の実を残す', t => {
  const { world, draw, part } = garden(t);
  draw();
  const height = part('arm-l').position.y;
  socialAction(world, { type: 'pet' }, true);
  world.tick += RESPONSE_TICKS / 2;
  draw();
  assert.ok(part('arm-l').position.y > height && part('arm-r').position.y > height);
  assert.ok(part('prop-heart').visible);
  world.social.response = null;
  Object.assign(world.character, { action: 'carry', carrying: 'fruit' });
  const { x, y } = world.character;
  draw({ pose: { x: x - .5, y, facing: 'right', moving: true } });
  assert.ok(part('prop-fruit').visible);
  assert.equal(part('prop-heart').visible, false);
  const carryHeight = part('prop-fruit').position.y;
  world.personality.gesture = { kind: 'fruit', tick: world.tick };
  world.tick += 3;
  draw();
  assert.ok(part('prop-fruit').position.y > carryHeight);
  world.personality.gesture = null;
  world.character.carrying = null;
  draw();
  assert.equal(part('prop-fruit').visible, false);
});

test('歩いても葉傘の柄が右手と葉をつなぎ、雨がやむか荷物を持つと葉も柄も消える', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  const walk = step => draw({ time: 1 + step, pose: { x: x + step, y, moving: true, facing: 'right' } });
  world.weather = 'rain';
  for (const step of [.1, .4, .7]) {
    walk(step);
    const leaf = part('prop-umbrella'), stalk = part('umbrella-stalk');
    assert.ok(leaf.visible && stalk.visible);
    const grip = stalk.children[0].localToWorld(new THREE.Vector3(0, -.5, 0));
    const top = stalk.children.at(-1).localToWorld(new THREE.Vector3(0, .5, 0));
    const palm = part('arm-r').worldToLocal(grip);
    assert.ok(palm.y > .5 && palm.length() < 1, '柄の下端が手の中にある');
    assert.ok(top.distanceTo(leaf.getWorldPosition(new THREE.Vector3())) < 1e-8);
  }
  for (const [weather, carrying] of [['sunny', null], ['rain', 'fruit']]) {
    world.weather = weather;
    world.character.carrying = carrying;
    walk(.8);
    assert.ok(!part('prop-umbrella').visible && !part('umbrella-stalk').visible);
  }
});

test('小石を持ち帰る間は背中の脇に見え、眺めるときは体の前で両手に収まる', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  world.character.action = 'walk';
  world.treasures.carrying = { kind: 'stone' };
  function palm(side) {
    const tip = part('arm-' + side).localToWorld(new THREE.Vector3(0, 1, 0));
    return part('prop-stone').worldToLocal(tip);
  }
  for (const step of [.1, .4]) {
    draw({ time: 1 + step, pose: { x, y: y - step, moving: true, facing: 'back' } });
    const stone = part('prop-stone');
    assert.ok(stone.visible && stone.position.x > part('head').scale.x);
    const right = palm('r');
    assert.ok(right.y < 0 && right.length() < .16);
  }
  world.character.action = 'rest';
  world.treasures.items.push(world.treasures.carrying);
  world.treasures.carrying = null;
  world.treasures.viewing = { kind: 'stone', until: 12 };
  draw({ time: 2 });
  const stone = part('prop-stone');
  assert.ok(stone.visible && stone.position.x === 0 && stone.position.z > part('head').scale.z);
  const left = palm('l'), right = palm('r');
  assert.ok(left.x < 0 && right.x > 0 && left.length() < .16 && right.length() < .16);
});

test('葉と小枝は歩行中は背中の脇に見え、組み込むときに両手の前へ戻る', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  for (const kind of ['leaf', 'twig']) {
    Object.assign(world.character, { action: 'walk', intent: 'build', carrying: kind });
    const item = () => part('prop-' + kind);
    for (const step of [.1, .4]) {
      draw({ time: 1 + step, pose: { x, y: y - step, moving: true, facing: 'back' } });
      const palm = part('arm-r').localToWorld(new THREE.Vector3(0, 1, 0));
      const origin = item().getWorldPosition(new THREE.Vector3());
      assert.ok(item().visible && item().position.x > part('head').scale.x);
      assert.ok(palm.distanceTo(origin) < .24);
    }
    world.character.action = 'build';
    draw();
    assert.equal(item().position.x, 0);
    assert.ok(item().position.z > part('head').scale.z);
    assert.equal(item().rotation.y, 0);
    world.character.carrying = null;
    draw();
    assert.ok(!item().visible);
  }
});

test('横向きで運ぶ材料は顔の手前か輪郭の外にあり、振り向く途中も手から離れない', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  for (const kind of ['leaf', 'twig']) {
    Object.assign(world.character, { action: 'walk', intent: 'build', carrying: kind });
    const before = structuredClone(world);
    const position = (facing, time) => {
      draw({ time, pose: { x, y, moving: true, facing } });
      const palm = part('arm-r').localToWorld(new THREE.Vector3(0, 1, 0));
      const item = part('prop-' + kind).getWorldPosition(new THREE.Vector3());
      assert.ok(palm.distanceTo(item) < .24);
      return item.sub(part('head').getWorldPosition(new THREE.Vector3()));
    };
    assert.ok(position('left', 2).z > .73);
    for (let i = 1; i <= 20; i++) position('right', 2 + i / 60);
    assert.ok(position('right', 3).x > .85);
    assert.deepEqual(world, before);
  }
});

test('食事用と貯蔵用の実を採る間だけ木を向いて枝を見上げ、両手を伸ばす', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  Object.assign(world.trees[0], { x, y, growth: 1, fruit: 2 });
  world.flowers.length = 0;
  draw();
  const arm = part('arm-l').position.y, tilt = part('head').rotation.x;
  for (const intent of ['forage', 'stockForage']) {
    Object.assign(world.character, { intent, action: intent, target: { x, y }, actionTicks: 6 });
    const before = structuredClone(world);
    draw({ time: 2 });
    const tree = part('pikarin-1').worldToLocal(new THREE.Vector3(x + .5, 0, y + .5));
    assert.ok(Math.abs(tree.x) < .01 && tree.z > 0);
    assert.ok(part('head').rotation.x < tilt);
    for (const side of ['l', 'r']) assert.ok(part('arm-' + side).position.y > arm);
    assert.deepEqual(world, before);
    Object.assign(world.character, { intent: null, action: 'rest', target: null });
    draw();
    assert.equal(part('arm-l').position.y, arm);
    assert.equal(part('head').rotation.x, tilt);
  }
});

test('実をかじる時刻に両手の実と口が接し、歩行中や実を眺める間はかじらない', t => {
  const { world, draw, part } = garden(t);
  const c = world.character, { x, y } = c;
  Object.assign(c, { action: 'eat', intent: 'carry', target: { x, y }, carrying: 'fruit', facing: 'left' });
  const open = () => part('upper-lip').parent.visible;
  const mouth = () => part('pikarin-1').worldToLocal(part('head').localToWorld(new THREE.Vector3(0, .051, 1)));
  const gap = () => mouth().distanceTo(part('prop-fruit').position);
  for (const tick of [6, 13, 20]) {
    world.tick = c.actionTicks = tick - 1;
    draw({ fraction: .95 });
    assert.ok(open());
    world.tick = c.actionTicks = tick;
    draw();
    assert.ok(!open() && gap() < .105);
    const fruit = part('prop-fruit').getWorldPosition(new THREE.Vector3());
    for (const side of ['l', 'r']) {
      const hand = part('arm-' + side).localToWorld(new THREE.Vector3(0, 1, 0));
      assert.ok(hand.distanceTo(fruit) < .2);
    }
    world.tick = c.actionTicks = tick + 3;
    draw({ fraction: .25 });
    assert.ok(open());
    draw({ fraction: .5 });
    assert.ok(!open() && gap() > .15);
  }
  world.tick = c.actionTicks = 6;
  draw({ pose: { x: x + .25, y, moving: true, facing: 'left' } });
  assert.ok(open() && gap() > .15);
  draw({ time: 1.02 });
  assert.ok(!open() && gap() < .105);
  assert.deepEqual(draw({ reduced: true, time: 0 }), draw({ reduced: true, time: 0, fraction: .75 }));
  assert.ok(open());
  world.personality.gesture = { kind: 'fruit', tick: 3 };
  const before = structuredClone(world);
  draw();
  assert.ok(part('eye-l').position.y < 0 && gap() > .15);
  assert.deepEqual(world, before);
});

test('日光浴では足元を保って両腕を上げ目を細め、移動中や終了後には元に戻る', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  draw();
  const anchor = part('pikarin-1').position.clone();
  const height = part('arm-l').position.y;
  Object.assign(world.character, { action: 'sunbathe', actionTicks: 1 });
  draw();
  const rising = part('arm-l').position.y;
  assert.ok(rising > height);
  world.character.actionTicks = 5;
  draw();
  assert.deepEqual(part('pikarin-1').position, anchor);
  for (const side of ['l', 'r']) {
    assert.ok(part('arm-' + side).position.y > rising);
    assert.equal(part('eye-' + side).visible, false);
  }
  for (const pose of [{ x, y: y - .5, moving: true, facing: 'front' }, null]) {
    if (!pose) world.character.action = 'rest';
    draw({ pose });
    for (const side of ['l', 'r']) {
      assert.equal(part('arm-' + side).position.y, height);
      assert.ok(part('eye-' + side).visible);
    }
  }
});

test('手元の小石に花色の玉を一粒なら中央、三粒なら左右対称に結び、しまうと消える', t => {
  const { world, draw, part } = garden(t);
  world.character.action = 'rest';
  const stone = { kind: 'stone', beads: [{ color: '#ff9588' }] };
  world.treasures.items.push(stone);
  world.treasures.viewing = { kind: 'stone', until: 12 };
  draw();
  const hand = part('prop-stone');
  assert.ok(hand.visible && part('prop-bead0').visible);
  assert.equal(part('prop-bead0').position.x, hand.position.x);
  stone.beads.push({ color: '#9ddfff' }, { color: '#fff3b0' });
  draw();
  const beads = stone.beads.map((_, i) => part('prop-bead' + i));
  const [left, center, right] = beads.map(b => b.position);
  assert.ok(beads.every(b => b.visible && b.position.y < hand.position.y));
  for (const [i, bead] of beads.entries()) {
    assert.ok(bead.children.some(mesh => mesh.material.color.equals(new THREE.Color(stone.beads[i].color))));
  }
  assert.equal(center.x, hand.position.x);
  assert.ok(left.x < center.x);
  assert.equal(center.x - left.x, right.x - center.x);
  assert.equal(left.y, right.y);
  delete stone.beads;
  draw();
  assert.ok(hand.visible && beads.every(b => !b.visible));
  world.treasures.viewing = null;
  draw();
  assert.ok(!hand.visible && beads.every(b => !b.visible));
});

test('途中の向きと手元は写真を挟んでも変化せず、庭の状態と乱数を維持する', t => {
  const { world, draw, part } = garden(t);
  draw();
  Object.assign(world.character, { action: 'carry', carrying: 'twig', facing: 'left' });
  const before = structuredClone(world);
  const picture = draw({ time: 1.04 });
  assert.ok(part('prop-twig').visible);
  draw({ map: true, time: 0 });
  assert.deepEqual(draw({ time: 1.04 }), picture);
  assert.deepEqual(world, before);
  let disposed = false;
  part('arm-l').material.addEventListener('dispose', () => { disposed = true; });
  t.after(() => assert.ok(disposed));
});

test('仲間の脇で伐採を始めても、立ち位置に合わせて斧が幹に届く', t => {
  const { world, draw, part } = garden(t);
  const c = world.character;
  Object.assign(c, { action: 'chop', actionTicks: 6, cutTarget: { x: c.x + 3, y: c.y } });
  for (const shift of [-11, 0, 11]) {
    draw({ figure: { shift, shiftY: 5 } });
    const { position, scale } = part('pikarin-1');
    const reach = (part('prop-axe').scale.z + .46) * scale.z;
    assert.ok(Math.abs(reach - Math.hypot(c.cutTarget.x + .5 - position.x, c.cutTarget.y + .5 - position.z)) < 1e-8);
  }
});

test('すれ違いの残りを歩く間はマスが同じでも左右の足を交互に上げる', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  for (const extraWalk of [.25, .75]) {
    draw({ time: 1 + extraWalk, pose: { x, y, moving: true, facing: 'front', extraWalk } });
    const [up, down] = extraWalk < .5 ? ['foot-r', 'foot-l'] : ['foot-l', 'foot-r'];
    assert.ok(part(up).position.y > part(down).position.y + .1);
  }
});

test('敷き葉から踏み出す間、支える足とその影は地面の同じ位置に残る', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  const locate = label => part(label).getWorldPosition(new THREE.Vector3());
  const walking = progress => draw({ time: 2 + progress, pose: { x, y: y + progress, moving: true, facing: 'front' } });
  walking(.1);
  const support = locate('foot-l');
  assert.ok(locate('contact-l').y > locate('pikarin-1').y);
  for (const progress of [.18, .23, .33, .42]) {
    walking(progress);
    const foot = locate('foot-l'), shadow = locate('contact-l');
    assert.ok(foot.distanceTo(support) < 1e-8);
    assert.ok(locate('foot-r').y > foot.y);
    assert.equal(shadow.x, foot.x);
    assert.equal(shadow.z, foot.z);
  }
});

test('近くで見ても体と手足に毛並みの模様や凹凸がなく、輪郭に産毛を描かない', t => {
  const { draw, part } = garden(t);
  draw();
  assert.ok(!part('head').getObjectByProperty('isLineSegments', true));
  for (const name of ['coat', 'arm-l', 'arm-r', 'foot-l', 'foot-r']) {
    const { material } = part(name);
    assert.ok(!material.map && !material.bumpMap, name);
  }
});

test('花を覚えたときも再会したときも、体内光の色を保ち手に持った花びらだけを描く', t => {
  const { world, draw, part } = garden(t);
  const { x, y } = world.character;
  const flower = Object.assign(world.flowers[0], { x, y: y + 1, phase: 'bloom' });
  Object.assign(world.character, { action: 'inspect', intent: 'inspect', inspectKind: 'flower',
    inspectFlowerId: flower.id, target: { x, y }, actionTicks: 3, light: 85 });
  world.treasures.carrying = { kind: 'petal', x, y: flower.y, tick: 0, color: flower.heritage.color };
  draw({ day: 0 });
  const light = part('coat').material.emissive.clone();
  for (const tick of [3, 103]) {
    world.tick = tick;
    rememberFlower(world, flower);
    const before = structuredClone(world);
    draw({ day: 0 });
    assert.deepEqual(part('coat').material.emissive, light);
    const props = part('pikarin-1').children.filter(child => child.visible && child.name.startsWith('prop-'));
    assert.deepEqual(props.map(child => child.name), ['prop-petal']);
    assert.deepEqual(world, before);
  }
});

test('体内光の強さで夜の体が明るくなり、手足の陰影と体色を保つ', t => {
  const { world, draw, part } = garden(t);
  world.character.light = 85;
  draw();
  const coat = part('coat').material;
  const color = coat.color.clone();
  const day = coat.emissiveIntensity;
  draw({ day: 0 });
  const night = coat.emissiveIntensity;
  assert.ok(night > day);
  assert.ok(part('arm-l').material.emissiveIntensity < night);
  assert.ok(part('foot-r').material.emissiveIntensity < night);
  world.character.light = 0;
  draw({ day: 0 });
  assert.equal(coat.emissiveIntensity, day);
  assert.deepEqual(coat.color, color);
});

test('笑顔の縁と舌、食事中や寝顔の口は正面から見えて横顔の丸みに沿う', t => {
  const { world, draw, part } = garden(t);
  function surfaceMaterial(x, y) {
    const head = part('head');
    const meshes = [];
    head.traverseVisible(node => { if (node.isMesh) meshes.push(node); });
    const ray = new THREE.Raycaster(head.localToWorld(new THREE.Vector3(x, y, 2)),
      head.getWorldDirection(new THREE.Vector3()).negate());
    const hits = ray.intersectObjects(meshes, false);
    const skin = hits.find(hit => hit.object === part('coat'));
    const depth = (skin.distance - hits[0].distance) / head.getWorldScale(new THREE.Vector3()).z;
    assert.ok(depth > 0 && depth < .01, '口と体表の間隔が顔の半径の1%未満');
    return hits[0].object.material;
  }
  draw();
  const rim = part('upper-lip').material;
  assert.equal(surfaceMaterial(.001, .17), rim);
  assert.equal(surfaceMaterial(.125, .186), rim);
  assert.equal(surfaceMaterial(.001, -.12), rim);
  const inside = surfaceMaterial(.001, .07), tongue = surfaceMaterial(.001, -.05);
  assert.equal(new Set([rim, inside, tongue]).size, 3);
  for (const [action, hunger, y] of [['eat', 0, .051], ['sleep', 0, .051], ['rest', 80, .119]]) {
    Object.assign(world.character, { action, hunger, actionTicks: 6, carrying: action === 'eat' ? 'fruit' : null });
    draw();
    assert.equal(surfaceMaterial(.001, y), rim);
  }
});
