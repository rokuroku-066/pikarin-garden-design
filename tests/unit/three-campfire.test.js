import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { CAMPFIRE_TICKS } from '../../src/simulation/campfire.js';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createCamera, mapCamera, projectScene, residentPositions } from '../../src/rendering/three/camera.js';
import { createCampfire } from '../../src/rendering/three/campfire.js';
import { createGrove } from '../../src/rendering/three/grove.js';
import { createResidents } from '../../src/rendering/three/residents.js';

test('焚火の勢いは点火からの経過で変わり、動きを減らすと静止し、範囲外や消火後は光を残さない', () => {
  const scene = new THREE.Scene(), sparks = [];
  const fire = createCampfire(scene, (...sample) => sparks.push(sample));
  const flames = scene.getObjectByName('campfire');
  const light = scene.children.find(part => part.isPointLight);
  const world = createWorld();
  world.campfire = { x: 2, y: 2, litTick: 1150 };
  world.tick = world.campfire.litTick + CAMPFIRE_TICKS / 2;
  const before = structuredClone(world);
  function draw(time, reduced = false, visible = true, fraction = 0) {
    sparks.length = 0;
    fire({ world, time, reduced, fraction, targets: [], grove: { visible: () => visible } });
    return { height: flames.scale.y, intensity: light.intensity, time: flames.material.uniforms.time.value,
      sparks: sparks.slice(), flames: flames.instanceMatrix.array.slice() };
  }
  const first = draw(1);
  assert.ok(flames.visible && light.intensity > 0 && sparks.length > 1);
  assert.equal(light.position.x, 2.5);
  assert.equal(light.position.z, 2.5);
  assert.notDeepEqual(draw(2), first);
  assert.deepEqual(draw(1), first);
  const still = draw(1, true);
  assert.ok(flames.visible && still.intensity > 0);
  assert.deepEqual(draw(3, true), still);
  assert.equal(draw(4, false, false).intensity, 0);
  assert.equal(flames.visible, false);
  assert.equal(sparks.length, 0);
  assert.deepEqual(draw(1), first);
  assert.deepEqual(world, before);
  // 揺れの位相をそろえ、点火直後と消える直前を燃焼中と比べる。
  for (const age of [0, CAMPFIRE_TICKS - 1]) {
    world.tick = world.campfire.litTick + age;
    const weak = draw(1);
    assert.ok(flames.visible && weak.height > 0 && weak.height < first.height);
    assert.ok(weak.intensity > 0 && weak.intensity < first.intensity);
    const next = draw(1, false, true, .5);
    assert.ok(age === 0 ? next.height > weak.height : next.height < weak.height);
    assert.deepEqual(draw(1, true), still);
  }
  world.campfire = null;
  draw(4);
  assert.equal(flames.visible, false);
  assert.equal(light.intensity, 0);
  assert.equal(sparks.length, 0);
});

test('地図の隅で四方から焚火を囲み、どの子も両手を脇から後ろへ垂らしてくつろぐ', t => {
  const world = createWorld(), scene = new THREE.Scene();
  world.tick = 1210;
  const fire = world.campfire = { x: 2, y: 2, litTick: 1200 };
  const flower = Object.assign(world.flowers[0], { x: 3, y: 2 });
  const bush = Object.assign(world.bushes[0], { x: 2, y: 1, growth: .95 });
  const grove = createGrove(scene), models = createResidents(scene);
  const drawFire = createCampfire(scene, () => {});
  t.after(() => { models.dispose(); grove.dispose(); });
  const follow = createCamera();
  for (const [i, [x, y]] of [[0, 2], [4, 2], [2, 0], [2, 4]].entries()) {
    if (i) world.characters.push({ ...structuredClone(world.characters[0]), id: i + 1 });
    Object.assign(world.characters[i].character, { x, y, action: 'warmByFire', intent: 'warmByFire', target: { x, y } });
  }
  const before = structuredClone(world);
  for (const { id } of world.characters) {
    const layout = gardenSceneLayout(world, { actorId: id });
    const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures.find(f => f.focused),
      time: 0, reduced: true, day: 0, targets: [] };
    const { yaw } = follow(frame, { watch: true, yaw: .47 }, 1280, 800);
    assert.equal(yaw, .47);
    Object.assign(frame, follow(frame, { watch: true }, 1280, 800));
    frame.grove = grove.update(frame);
    assert.ok(!frame.grove.visible(flower) && !frame.grove.visible(bush));
    drawFire(frame);
    models.update(frame);
    scene.updateMatrixWorld();
    const view = projectScene(frame, 1280, 800);
    const center = new THREE.Vector3(fire.x + .5, .54, fire.y + .5);
    for (const height of [center.y, 1.22]) {
      const p = center.clone().setY(height).project(frame.camera);
      assert.deepEqual(view.pick(640 * (p.x + 1), 400 * (1 - p.y)).tile, { x: fire.x, y: fire.y });
    }
    const actor = scene.getObjectByName('pikarin-' + id);
    const face = actor.getWorldDirection(new THREE.Vector3());
    assert.ok(face.dot(frame.camera.position.clone().sub(actor.position)) > 0);
    assert.ok(face.dot(center.clone().sub(actor.position)) > 0);
    for (const arm of ['arm-l', 'arm-r']) {
      const limb = actor.getObjectByName(arm);
      const hand = actor.worldToLocal(limb.localToWorld(new THREE.Vector3(0, 1, 0)));
      assert.ok(hand.y >= 0 && hand.y < .1, '手先を地面近くまで下げる');
      assert.ok(hand.z < -.2 && Math.abs(hand.x) > .4, '足と反対側の脇に両手を出す');
    }
  }
  const map = grove.update({ world, camera: mapCamera(gardenSceneLayout(world)), targets: [],
    residents: [], center: { x: 24, z: 18 }, range: 36 });
  assert.ok(map.visible(flower) && map.visible(bush));
  assert.deepEqual(world, before);
});

test('火に着いたら普段の目と口のまま腰を下ろし、足を前に伸ばすのは暖まる間だけ', t => {
  const world = createWorld(), scene = new THREE.Scene(), models = createResidents(scene);
  t.after(models.dispose);
  const follow = createCamera(), c = world.character;
  const part = name => scene.getObjectByName(name);
  function draw(action, moving = false) {
    c.action = action;
    const pose = moving ? { x: c.x, y: c.y, moving, facing: 'right' } : null;
    const layout = gardenSceneLayout(world, { pose });
    const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0],
      time: 0, reduced: true, day: 0, targets: [] };
    Object.assign(frame, follow(frame, {}, 1280, 800));
    models.update(frame);
    return projectScene(frame, 1280, 800).characterBounds;
  }
  const standing = draw('lightFire');
  const height = part('head').position.y;
  const hand = part('arm-l').position.clone();
  world.campfire = { x: c.x + 2, y: c.y, litTick: world.tick };
  draw('walk', true);
  const swinging = part('arm-l').position.clone();
  draw('warmByFire', true);
  assert.equal(part('head').position.y, height, '歩行の補間中はまだ座らない');
  assert.deepEqual(part('arm-l').position, swinging);
  const sitting = draw('warmByFire');
  assert.ok(sitting.height < standing.height);
  assert.ok(Math.abs(part('head').position.y - part('head').scale.y) < .02);
  assert.ok(part('head').position.z < 0 && part('head').rotation.x < -.2);
  assert.ok(part('upper-lip').parent.visible);
  for (const side of ['l', 'r']) {
    assert.ok(part('eye-' + side).visible);
    const foot = part('foot-' + side);
    assert.ok(foot.position.z > .35 && foot.rotation.x < 0);
    assert.equal(part('contact-' + side).position.z, foot.position.z);
  }
  world.campfire = null;
  draw('warmByFire');
  assert.equal(part('head').position.y, height);
  assert.equal(part('head').position.z, 0);
  assert.deepEqual(part('arm-l').position, hand);
  assert.ok(part('foot-l').position.z < .1);
});
