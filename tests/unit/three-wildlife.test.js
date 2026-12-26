import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { FIREFLY_FADE_TICKS } from '../../src/simulation/fireflies.js';
import { createSeedMotion } from '../../src/rendering/emergence.js';
import { fireflyVisibility } from '../../src/rendering/fireflies.js';
import { flowerTip } from '../../src/rendering/three/grove.js';
import { createLight } from '../../src/rendering/three/light.js';
import { createWildlife, guestPosition } from '../../src/rendering/three/wildlife.js';

// 実際に描く部品の中心を読む。モデルの回転や芯への補正も含めて比べる。
function wildlife(world) {
  const scene = new THREE.Scene(), draw = createWildlife(scene);
  const mesh = scene.children[0], matrix = new THREE.Matrix4(), color = new THREE.Color();
  function sample(fraction = 0, time = (world.tick + fraction) / 4, visible = true) {
    const guest = guestPosition(world, time, fraction);
    draw({ world, time, fraction, guest, grove: { visible: () => visible } });
    return guest;
  }
  function parts(hex) {
    const result = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getColorAt(i, color);
      if (color.getHex() !== hex) continue;
      mesh.getMatrixAt(i, matrix);
      result.push(new THREE.Vector3().setFromMatrixPosition(matrix));
    }
    return result;
  }
  return { sample, parts, mesh };
}

test('小鳥は左右どちらへ実を運ぶときも、止まった枝から飛び立つ', () => {
  for (const seed of ['11', 'ぴかりんの庭']) {
    const world = stepWorld(createWorld({ seed }), 319);
    const { sample, parts } = wildlife(world);
    sample(.93);
    const perch = parts(0x3b87b5)[0];
    sample(.93, 1, false);
    assert.equal(parts(0x3b87b5).length, 0);
    stepWorld(world);
    assert.equal(world.bird.phase, 'carry');
    assert.equal(world.bird.target.x < world.bird.x, seed === '11');
    sample();
    assert.ok(parts(0x3b87b5)[0].distanceTo(perch) < .05);
    assert.equal(parts(0xde4624).length, 1);
    stepWorld(world, 16);
    sample();
    const [body, head] = parts(0x3b87b5);
    assert.equal(head.x < body.x, seed === '11');
    assert.ok(body.distanceTo(perch) > 1);
  }
});

test('埋めた実を最後の跳躍中だけリスの手元にも描き、着地後や撮影時は消す', () => {
  const world = stepWorld(createWorld(), 207);
  const { sample, parts } = wildlife(world);
  sample();
  assert.equal(parts(0xf05c26).length, 1);
  stepWorld(world);
  assert.equal(world.landscape.carry, null);
  assert.equal(world.landscape.buried.at(-1).tick, world.tick);
  for (let i = 0; i < 5; i++) {
    sample(0, 0);
    assert.equal(parts(0xf05c26).length, 0);
    sample(.95);
    const fruit = parts(0xf05c26);
    assert.equal(fruit.length, 1);
    if (i === 4) assert.ok(fruit[0].y < .15);
    stepWorld(world);
  }
  sample();
  assert.equal(parts(0xf05c26).length, 0);
});

test('来訪者は一つのtick内でも進み、目と跳躍の向きが進路に合う', () => {
  const world = stepWorld(createWorld(), 896);
  const { sample, parts } = wildlife(world);
  const start = sample(), middle = sample(.5);
  assert.ok(start.z > middle.z && middle.y > start.y);
  for (const kind of ['frog', 'squirrel', 'snail']) {
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      world.outings.guest = { kind, x: 10 + dx, y: 10 + dy, from: { x: 10, y: 10 }, moved: world.tick - 2 };
      const p = sample(.5);
      const [left, right] = parts(0x24191a);
      const eyes = left.lerp(right, .5);
      assert.ok(Math.abs(eyes.y - p.eyeY) < .0001);
      assert.ok((eyes.x - p.x) * dx + (eyes.z - p.z) * dy > .28);
      assert.equal(p.y === 0, kind === 'snail');
      assert.equal(sample(0, 0).progress, 1);
    }
  }
});

test('蝶は花の芯へ近づき、曇って飛び去るときも同じ位置から離れる', () => {
  const world = stepWorld(createWorld(), 1154);
  const { sample, parts } = wildlife(world);
  const tip = flowerTip(world.flowers.find(f => f.id === world.butterflies[0].targetFlowerId));
  tip.y += .06;
  let previous;
  for (; world.tick <= 1214; stepWorld(world)) {
    for (const fraction of [0, .25, .5, .75]) {
      sample(fraction);
      const [center] = parts(0x342628);
      if (previous) assert.ok(center.distanceTo(previous) < .09);
      if (world.tick === 1167 || world.tick === 1200 && !fraction) assert.ok(center.distanceTo(tip) < .01);
      previous = center;
    }
    if (world.tick === 1199) {
      sample(0, 0, false);
      assert.equal(parts(0x342628).length, 0);
    }
  }
  assert.ok(previous.distanceTo(tip) > .5);
});

test('風向きが変わる前後で綿毛の軌道をつなぎ、撮影と描き直しで世界を変えない', () => {
  const world = stepWorld(createWorld(), 399);
  const seed = world.flowerSeeds.find(s => s.id === 3);
  const sample = createSeedMotion();
  const old = sample(world, seed, 1, .95);
  stepWorld(world);
  const before = structuredClone(world);
  const current = sample(world, seed, 1, 0);
  assert.ok(Math.hypot(current.x - old.x, current.y - old.y) < .01);
  assert.deepEqual(sample(world, seed, 0, 0), seed);
  assert.deepEqual(sample(world, seed, 1, 0), current);
  assert.deepEqual(world, before);
  stepWorld(world, 6);
  assert.deepEqual(sample(world, seed, 1, 0), createSeedMotion()(world, seed, 1, 0));
});

test('蛍の明滅を抑えても出現と消灯は保ち、出現直後の消灯で光量を増やさない', () => {
  const world = createWorld(), scene = new THREE.Scene(), draw = createLight(scene);
  const fly = { id: 0, x: 4, y: 5, phase: 'glow', age: 100, fadeTicks: 0 };
  world.fireflies = [fly];
  function brightness(tick, reduced) {
    world.tick = tick;
    draw({ world, day: 0, reduced, time: reduced ? 0 : tick / 4, center: fly, range: 10,
      grove: { lanterns: [] }, residents: [] });
    const color = new THREE.Color(), sparks = scene.children[0];
    if (!sparks.count) return 0;
    // 消え際には外側の弱い光が先に消え、芯だけが残る。
    sparks.getColorAt(sparks.count - 1, color);
    return color.r;
  }
  assert.notEqual(brightness(1608, false), brightness(1624, false));
  const steady = brightness(1608, true);
  assert.equal(steady, brightness(1624, true));
  Object.assign(fly, { id: 26, phase: 'fade', age: 5, fadeTicks: FIREFLY_FADE_TICKS });
  let last = steady;
  for (let t = 7177; fly.fadeTicks; t++, fly.age++, fly.fadeTicks--) {
    const value = brightness(t, true);
    assert.ok(value < last && Math.abs(value - steady * fireflyVisibility(fly)) < .005);
    last = value;
  }
  assert.equal(fireflyVisibility(fly), 0);
});

test('小魚の折り返しで目と尾が飛ばず、狭い池でもひれまで水面に収まる', () => {
  const world = createWorld(), { sample, parts, mesh } = wildlife(world);
  sample(0, 6.768);
  const eye = parts(0x17272a)[0], tail = parts(0xff9a4b)[1];
  sample(0, 6.784);
  assert.ok(parts(0x17272a)[0].distanceTo(eye) < .03);
  assert.ok(parts(0xff9a4b)[1].distanceTo(tail) < .03);
  world.config.season = 'summer';
  world.flowers = [];
  world.hydrology.level = 1;
  for (const patch of world.coevolution.patches) patch.midges = 1;
  for (const [i, tile] of world.tiles.entries()) {
    tile.terrain = i % world.width < 4 && i / world.width < 3 ? 'water' : 'land';
  }
  const m = new THREE.Matrix4();
  for (let time = 0; time < 20; time += .1) {
    sample(0, time);
    assert.equal(parts(0x17272a).length, 10);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const e = m.elements;
      for (const [axis, limit] of [[0, 4], [2, 3]]) {
        const radius = Math.hypot(e[axis], e[4 + axis], e[8 + axis]);
        assert.ok(e[12 + axis] >= radius && e[12 + axis] <= limit - radius);
      }
    }
  }
});
