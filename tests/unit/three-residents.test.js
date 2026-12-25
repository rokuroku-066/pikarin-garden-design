import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { RESPONSE_TICKS, socialAction } from '../../src/character/social.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { mapCamera, residentPositions } from '../../src/rendering/three/camera.js';
import { createResidents } from '../../src/rendering/three/residents.js';

// WebGLを立ち上げずに実際のモデルと表示位置を検査する。
function garden(t) {
  const world = createWorld();
  const scene = new THREE.Scene();
  const residents = createResidents(scene);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(world.character.x, 3, world.character.y + 5);
  const part = name => scene.getObjectByName(name);
  function draw({ time = 1, pose, map = false, day = 1 } = {}) {
    const layout = gardenSceneLayout(world, { pose });
    const positions = residentPositions(world, layout);
    residents.update({ world, layout, camera: map ? mapCamera(layout) : camera, time, day,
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
