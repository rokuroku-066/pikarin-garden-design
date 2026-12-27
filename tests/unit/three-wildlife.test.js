import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { FIREFLY_FADE_TICKS } from '../../src/simulation/fireflies.js';
import { updateGuest } from '../../src/simulation/outings.js';
import { releaseFlowerSeeds, windAt } from '../../src/simulation/dispersal.js';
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
  return { sample, parts, mesh, scene };
}

test('小鳥は左右どちらへ実を運ぶときも、止まった枝から飛び立つ', () => {
  for (const dx of [-1, 1]) {
    const world = createWorld(), tree = world.trees[0];
    world.tick = 300;
    tree.fruit = 3;
    world.bird = { phase: 'perch', rest: 1, treeId: tree.id, x: tree.x, y: tree.y,
      target: { x: tree.x, y: tree.y }, heritage: null, watchUntil: 0 };
    const { sample, parts } = wildlife(world);
    sample(.93);
    const perch = parts(0x3b87b5)[0];
    sample(.93, 1, false);
    assert.equal(parts(0x3b87b5).length, 0);
    stepWorld(world);
    assert.equal(world.bird.phase, 'carry');
    // 行き先の選択から切り離し、同じ枝から左右両方への折り返しを比べる。
    world.bird.target = { x: tree.x + dx * 8, y: tree.y };
    sample();
    assert.ok(parts(0x3b87b5)[0].distanceTo(perch) < .05);
    assert.equal(parts(0xde4624).length, 1);
    stepWorld(world, 16);
    sample();
    const [body, head] = parts(0x3b87b5);
    assert.ok((world.bird.x - tree.x) * dx > 0);
    assert.ok((head.x - body.x) * dx > 0);
    assert.ok(body.distanceTo(perch) > 1);
  }
});

test('埋めた実を最後の跳躍中だけリスの手元にも描き、着地後や撮影時は消す', () => {
  const world = createWorld();
  // リスがどの木を選んでも実を持ち出せるようにし、観察による足止めなしで進める。
  for (const tree of world.trees) tree.fruit = 3;
  world.tick = 68;
  updateGuest(world);
  assert.ok(world.landscape.carry);
  const { sample, parts } = wildlife(world);
  while (world.landscape.carry && world.tick < 316) {
    sample();
    assert.equal(parts(0xf05c26).length, 1);
    world.tick++;
    updateGuest(world);
  }
  assert.equal(world.landscape.carry, null);
  assert.equal(world.landscape.buried.at(-1).tick, world.tick);
  for (let i = 0; i < 5; i++) {
    sample(0, 0);
    assert.equal(parts(0xf05c26).length, 0);
    sample(.95);
    const fruit = parts(0xf05c26);
    assert.equal(fruit.length, 1);
    const hands = parts(0xe88a48);
    assert.equal(hands.length, 2);
    assert.ok(hands.every(hand => hand.distanceTo(fruit[0]) < .15));
    assert.ok(hands[0].distanceTo(hands[1]) > .2);
    if (i === 4) assert.ok(fruit[0].y < .15);
    stepWorld(world);
  }
  sample();
  assert.equal(parts(0xf05c26).length, 0);
  assert.equal(parts(0x759335).length, 0);
});

test('跳躍と方向転換に尾や殻が付き、来訪者が去ると残らない', () => {
  const world = createWorld(), { sample, scene } = wildlife(world);
  world.tick = 80;
  for (const [kind, name] of [['squirrel', 'squirrel-tail'], ['snail', 'snail-shell'], ['frog', null], [null, null]]) {
    world.outings.guest = kind && { kind, x: 11, y: 10, from: { x: 10, y: 10 }, moved: 78 };
    const before = structuredClone(world);
    for (const time of [20, 0, 20]) {
      const p = sample(.5, time);
      const shown = [];
      scene.traverseVisible(obj => {
        if (obj.name === 'squirrel-tail' || obj.name === 'snail-shell') shown.push(obj);
      });
      assert.deepEqual(shown.map(m => m.name), name ? [name] : []);
      if (!name) continue;
      const root = shown[0].parent;
      assert.ok(root.position.distanceTo(p) < .0001);
      assert.equal(root.rotation.y, p.yaw);
    }
    assert.deepEqual(world, before);
  }
});

test('来訪者は一つのtick内でも進み、目と跳躍の向きが進路に合う', () => {
  const world = createWorld();
  world.tick = 28;
  world.outings.guest = { kind: 'frog', x: 10, y: 9, from: { x: 10, y: 10 }, moved: world.tick };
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
  const world = createWorld();
  world.tick = 600;
  const flower = world.flowers.find(f => f.phase === 'bloom' && f.x >= 3 && f.y >= 3);
  flower.progress = 0;
  // 12歩で花に着き、受粉の完了前に曇る。
  world.butterflies.push({ id: 0, phase: 'flower', targetFlowerId: flower.id,
    x: flower.x - .7, y: flower.y, visitTicks: 0, remainingTicks: 300 });
  const { sample, parts } = wildlife(world);
  const tip = flowerTip(flower);
  tip.y += .06;
  let previous;
  for (let elapsed = 0; elapsed <= 60; elapsed++) {
    if (elapsed === 46) world.weather = 'cloudy';
    if (elapsed) stepWorld(world);
    if (elapsed === 46) assert.equal(world.butterflies[0].phase, 'leave');
    for (const fraction of [0, .25, .5, .75]) {
      sample(fraction);
      const [center] = parts(0x342628);
      if (previous) assert.ok(center.distanceTo(previous) < .09);
      if (elapsed === 13 || elapsed === 46 && !fraction) assert.ok(center.distanceTo(tip) < .01);
      previous = center;
    }
    if (elapsed === 45) {
      sample(0, 0, false);
      assert.equal(parts(0x342628).length, 0);
    }
  }
  assert.ok(previous.distanceTo(tip) > .5);
});

test('蝶の前後の羽に個体と訪花の色を使い、株を隠すと羽も小虫も消える', () => {
  const world = createWorld(), { sample, scene, parts } = wildlife(world);
  const plant = world.flowers.find(f => f.phase === 'bloom');
  world.flowers = [plant];
  plant.heritage.color = '#c6a1ff';
  for (const patch of world.coevolution.patches) patch.midges = 1;
  world.butterflies = [{ id: 1, phase: 'flower', x: plant.x, y: plant.y, targetFlowerId: plant.id, lastFlowerId: plant.id }];
  world.coevolution.visitor = { id: 1, color: '#9ddfff' };
  const before = structuredClone(world), color = new THREE.Color(), matrix = new THREE.Matrix4();
  for (const visible of [true, false, true]) {
    sample(0, 2.5, visible);
    assert.equal(parts(0xe49925).length, Number(visible));
    for (const [name, tint] of [['forewings', 0x9ddfff], ['hindwings', 0xc6a1ff]]) {
      const wings = scene.getObjectByName(name);
      assert.equal(wings.count, visible ? 2 : 0);
      for (let i = 0; i < wings.count; i++) {
        wings.getColorAt(i, color);
        wings.getMatrixAt(i, matrix);
        assert.equal(color.getHex(), tint);
        const root = new THREE.Vector3().setFromMatrixPosition(matrix);
        assert.ok(root.distanceTo(parts(0x342628)[0]) < .03);
      }
    }
  }
  assert.deepEqual(world, before);
});

test('風向きが変わる前後で綿毛の軌道をつなぎ、撮影と描き直しで世界を変えない', () => {
  const world = createWorld();
  // 風向の切り替わりを、木立の風陰で着地しない追加草地で迎える。
  world.tick = 399;
  releaseFlowerSeeds(world, world.flowers.find(f => f.phase === 'seed'));
  const [seed] = world.flowerSeeds;
  Object.assign(seed, { x: 36, y: 28 });
  const { dx, dy } = windAt(world, seed);
  const sample = createSeedMotion();
  const old = sample(world, seed, 1, .95);
  stepWorld(world);
  const wind = windAt(world, seed);
  assert.ok(seed.flight > 0 && (wind.dx !== dx || wind.dy !== dy));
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
  const { sample, parts } = wildlife(world);
  sample();
  assert.equal(parts(0xc96333).length, 1);
  assert.equal(parts(0xc4e5cf).length, 2);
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
  sample();
  assert.equal(parts(0xc96333).length, 0);
  assert.equal(parts(0xc4e5cf).length, 0);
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
