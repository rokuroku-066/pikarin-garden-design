import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { socialAction } from '../../src/character/social.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { mapCamera, residentPositions } from '../../src/rendering/three/camera.js';
import { createResidents } from '../../src/rendering/three/residents.js';

function garden(t, tick = 0) {
  const world = stepWorld(createWorld(), tick);
  const scene = new THREE.Scene(), models = createResidents(scene);
  t.after(() => models.dispose());
  const camera = new THREE.PerspectiveCamera();
  const part = (name, id = 1) => scene.getObjectByName('pikarin-' + id).getObjectByName(name);
  const point = (name, id) => part(name, id).getWorldPosition(new THREE.Vector3());
  const tip = (side, id) => part('arm-' + side, id).localToWorld(new THREE.Vector3(0, 1, 0));
  function draw(fraction = 0, { pose, reduced, map } = {}) {
    const layout = gardenSceneLayout(world, { pose });
    const residents = residentPositions(world, layout);
    const time = reduced ? 0 : (world.tick + fraction) / 4;
    models.update({ world, layout, residents, reduced, fraction, time, day: 1, range: 64,
      camera: map ? mapCamera(layout) : camera, focus: layout.figures[0], center: residents[0] });
    scene.updateMatrixWorld();
    return residents;
  }
  return { world, draw, part, point, tip };
}

test('小石を持っても風の葉を追い、逃した葉だけが飛び去る', t => {
  const { world, draw, part, point } = garden(t);
  while (world.tick < 400 && !world.outings.trips.some(t => t.kind === 'wind')) stepWorld(world);
  const trip = world.outings.trips.find(t => t.kind === 'wind');
  assert.ok(trip && trip.to.x > trip.from.x);
  // 手に持つ宝物と葉を逃す条件を固定し、追いかける距離は今の庭に合わせる。
  world.treasures.carrying = { kind: 'stone', ...trip.from, tick: world.tick };
  trip.caught = false;
  const saved = structuredClone(world);
  draw();
  assert.ok(part('prop-stone').visible && part('prop-wind-leaf').visible);
  assert.ok(point('prop-wind-leaf').x > world.character.x + 1.5);
  assert.deepEqual(world, saved);
  while (trip.arrived == null && world.tick < trip.since + 40) stepWorld(world);
  assert.equal(trip.arrived, world.tick);
  draw();
  const start = point('prop-wind-leaf');
  stepWorld(world, 8);
  draw();
  assert.ok(point('prop-wind-leaf').x > start.x + 2);
  assert.ok(part('prop-wind-leaf').scale.x < 1);
  stepWorld(world, 4);
  draw();
  assert.ok(!part('prop-wind-leaf').visible);
});

test('風の葉は受け止める直前まで手を離れ、追いつくと両手の間に収まる', t => {
  const { world, draw, point, tip } = garden(t);
  const c = world.character;
  const from = { x: c.x, y: c.y }, to = { x: c.x, y: c.y + 5 };
  const trip = { id: 1, kind: 'wind', from, to, caught: true, since: 0 };
  world.outings.trips.push(trip);
  Object.assign(c, { action: 'walk', target: to, path: [to] });
  draw();
  const gap = side => point('prop-wind-leaf').distanceTo(tip(side));
  for (const side of ['l', 'r']) assert.ok(gap(side) > 1);
  world.tick = trip.arrived = 15;
  Object.assign(c, to, { action: 'explore', path: [] });
  draw(0, { pose: { ...to, y: to.y - 1, moving: true, facing: 'front' } });
  for (const side of ['l', 'r']) assert.ok(gap(side) > 1);
  world.tick += 3;
  draw();
  for (const side of ['l', 'r']) assert.ok(gap(side) < .2);
});

test('実を次の一歩の方向に転がし、歩き始めに地面へ残し、近づいてから拾う', t => {
  const { world, draw, part, point, tip } = garden(t);
  const c = world.character;
  const from = { x: c.x, y: c.y }, to = { x: c.x, y: c.y + 1 };
  Object.assign(c, { carrying: 'fruit', action: 'carry', intent: 'carry', path: [to], facing: 'right' });
  world.outings.pauses.push({ id: 1, kind: 'roll', from, to, since: 0 });
  world.tick = 7;
  draw(.95);
  const ground = point('prop-fruit');
  assert.ok(ground.y < .2 && ground.z > to.y + .5 && Math.abs(ground.x - to.x - .5) < 1e-6);
  world.tick++;
  world.outings.pauses.length = 0;
  Object.assign(c, to, { previousX: from.x, previousY: from.y, facing: 'front', path: [], action: 'eat' });
  const before = structuredClone(world);
  const walk = distance => draw(distance, { pose: { ...from, y: from.y + distance, moving: true, facing: 'front' } });
  assert.ok(walk(0)[0].rollingFruit.distanceTo(ground) < 1e-6);
  draw(0, { reduced: true, map: true });
  assert.ok(walk(.5)[0].rollingFruit.distanceTo(ground) < 1e-6);
  assert.ok(part('head').rotation.x > 0);
  walk(.9);
  assert.ok(point('prop-fruit').y > ground.y + .15);
  for (const s of ['l', 'r']) assert.ok(tip(s).distanceTo(point('prop-fruit')) < .2);
  assert.equal(draw()[0].rollingFruit, null);
  assert.deepEqual(world, before);
});

test('相合い傘は向きによらず二人の中点で、並ぶ方向へ広がり、離れると別々に開く', t => {
  const { world, draw, part, point } = garden(t);
  world.weather = 'rain';
  const other = structuredClone(world.characters[0]);
  other.id = 2;
  world.characters.push(other);
  for (const a of world.characters) Object.assign(a.character, { action: 'walk', path: [{ x: 11, y: 13 }] });
  for (const [dx, dz, facing] of [[-1, 0, 'left'], [0, 2, 'right'], [1, 1, 'back']]) {
    Object.assign(world.character, { x: 10, y: 10, facing });
    Object.assign(other.character, { x: 10 + dx, y: 10 + dz });
    const [a, b] = draw();
    const leaf = part('prop-umbrella');
    const center = point('prop-umbrella');
    assert.ok(Math.abs(center.x - (a.x + b.x) / 2) < 1e-6);
    assert.ok(Math.abs(center.z - (a.z + b.z) / 2) < 1e-6);
    assert.ok(center.y > Math.max(a.size, b.size));
    for (const { x, z } of [a, b]) {
      const head = leaf.worldToLocal(new THREE.Vector3(x, center.y, z));
      assert.ok(Math.abs(head.x) < .65 && Math.abs(head.z) < 1e-6);
    }
    assert.ok(!part('prop-umbrella', 2)?.visible);
    const end = part('umbrella-stalk').children.at(-1).localToWorld(new THREE.Vector3(0, .5, 0));
    assert.ok(end.distanceTo(center) < 1e-6);
    world.tick++;
  }
  other.character.x += 4;
  draw();
  assert.ok(part('prop-umbrella').visible && part('prop-umbrella', 2).visible);
});

test('最後の一歩で脇の葉と持ち手を一緒に正面へ移す', t => {
  const { world, draw, part, point, tip } = garden(t);
  const c = world.character;
  Object.assign(c, { carrying: 'leaf', action: 'build', intent: 'build', facing: 'front' });
  let last;
  for (let i = 0; i <= 45; i++) {
    world.tick = c.actionTicks = Math.floor(i / 15);
    const pose = { x: c.x, y: c.y - 1 + i / 45, moving: i < 45, facing: 'front' };
    draw(i % 15 / 15, { pose });
    const leaf = point('prop-leaf');
    if (last) assert.ok(last.distanceTo(leaf) < .1);
    else assert.ok(part('prop-leaf').position.x > .5);
    assert.ok(tip('r').distanceTo(leaf) < .25);
    last = leaf;
  }
  assert.equal(part('prop-leaf').position.x, 0);
  assert.ok(tip('l').distanceTo(last) < .2);
});

test('挨拶の前後も宝物を持ち替えず、空いた手を上げる', t => {
  const { world, draw, part, tip } = garden(t);
  world.treasures.carrying = { kind: 'stone' };
  const other = structuredClone(world.characters[0]);
  other.id = 2;
  world.characters.push(other);
  const heights = [];
  for (const ticks of [2, 7, 12]) {
    world.tick = ticks;
    for (const a of world.characters) {
      const target = { x: a.id + 10, y: 10 };
      Object.assign(a.character, target, { target, actionTicks: ticks, moveCooldown: 2 });
    }
    draw();
    const stone = part('prop-stone');
    assert.ok(stone.position.x > .45 && stone.worldToLocal(tip('r')).length() < .16);
    heights.push(part('arm-l').position.y);
  }
  assert.ok(heights[1] > heights[0] && heights[1] > heights[2]);
});

test('光遊びの玉は次のマスへ先回りし、本人が回っても行き先を保つ', t => {
  const { world, draw, point, part } = garden(t);
  socialAction(world, { type: 'play' }, true);
  stepWorld(world, 14);
  const { previous, target } = world.social.task;
  draw();
  const first = point('prop-play');
  draw(.75);
  assert.ok(point('prop-play').y > first.y);
  stepWorld(world, 2);
  assert.equal(world.character.y, previous.y);
  for (const facing of ['left', 'back']) {
    world.character.facing = facing;
    draw(.1);
    const p = point('prop-play');
    assert.ok(Math.hypot(p.x - target.x - .5, p.z - target.y - .5) < 1e-6);
  }
  world.social.task = null;
  draw();
  assert.ok(!part('prop-play').visible);
});

test('斧の振りと光の粒が同じ tick 内でも進み、動きを減らすと静止する', t => {
  const { world, draw, part, point } = garden(t);
  const c = world.character;
  Object.assign(c, { action: 'chop', actionTicks: 2, cutTarget: { x: c.x + 3, y: c.y } });
  draw();
  const first = part('prop-axe').rotation.x;
  draw(.5);
  const middle = part('prop-axe').rotation.x;
  draw(.95);
  assert.ok(first < middle && middle < part('prop-axe').rotation.x);
  const bud = world.flowers.find(f => f.id === 5);
  world.tick = 1386;
  const target = { x: bud.x - 3, y: bud.y };
  Object.assign(c, target, { target, action: 'shareLight', intent: 'shareLight', light: 85,
    actionTicks: 15, lightTarget: { id: bud.id, x: bud.x, y: bud.y } });
  for (const reduced of [false, true]) {
    draw(0, { reduced });
    const start = point('prop-gift0');
    draw(.5, { reduced });
    assert.equal(start.distanceTo(point('prop-gift0')) < 1e-6, reduced);
  }
});
