import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { createGround } from '../../src/rendering/three/ground.js';
import { skyState } from '../../src/rendering/three/sky.js';

function groundScene(t, world) {
  const scene = new THREE.Scene(), ground = createGround(scene);
  t.after(ground.dispose);
  function draw(snow = 0) {
    world.seasons.snow = snow;
    world.tick++;
    const before = structuredClone(world);
    ground.update({ world, ...skyState(world), time: 0, camera: new THREE.PerspectiveCamera(),
      center: { x: 15, z: 14 }, range: 16, residents: [] });
    assert.deepEqual(world, before);
    return scene.children.find(mesh => mesh.geometry.attributes.powder).geometry.attributes;
  }
  return { scene, draw };
}

test('草・道・湿り・積雪だけでは地形の法線を作り直さず、水深やたねの変化には追従する', t => {
  const world = createWorld();
  const { scene, draw } = groundScene(t, world);
  const { position, normal, color } = draw();
  const terrain = scene.children.find(mesh => mesh.geometry.attributes.powder).geometry;
  let lastPosition = 0, lastNormal = 0;
  function checkRebuilt() {
    assert.ok(position.version > lastPosition && normal.version > lastNormal);
    lastPosition = position.version;
    lastNormal = normal.version;
    const reference = terrain.clone();
    reference.computeVertexNormals();
    assert.deepEqual(normal.array, reference.attributes.normal.array);
  }
  checkRebuilt();
  const tile = world.tiles[world.width + 1];
  const initialColor = color.version;
  tile.grass = 0;
  draw();
  tile.wear = .8;
  draw();
  tile.moisture = .1;
  draw();
  draw(.5);
  assert.equal(color.version, initialColor + 4);
  assert.equal(position.version, lastPosition);
  assert.equal(normal.version, lastNormal);

  tile.shallow = 1;
  draw(.5);
  checkRebuilt();
  world.config.seed = '別の庭';
  draw(.5);
  checkRebuilt();
});

test('庭の端が乾くと外の地面と草房も同じ色に変わり、林では元の緑が残る', t => {
  const world = createWorld({ season: 'summer' });
  const { scene, draw } = groundScene(t, world);
  for (const tile of world.tiles) tile.moisture = .7;
  for (let z = 0; z < world.height; z++) world.tiles[z * world.width].grass = .52;
  const { position, color } = draw();
  const wet = color.array.slice();
  const heights = position.array.slice();
  for (let z = 0; z < world.height; z++) world.tiles[z * world.width].moisture = .1;
  draw();
  const tone = (x, z) => {
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) === x && position.getZ(i) === z) return color.getX(i) / color.getY(i);
    }
    assert.fail('地面の頂点がありません');
  };
  for (const z of [-1, 10, world.height + 1]) {
    assert.ok(tone(-1, z) > tone(-4, z) && tone(-4, z) > tone(-12, z));
    assert.ok(Math.abs(tone(-1, z) - tone(.5, z)) < .001);
  }
  const grass = scene.children.find(mesh => mesh.geometry.attributes.blade);
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
  grass.material.onBeforeCompile(shader);
  const { data, width } = shader.uniforms.groundField.value.image;
  assert.ok(data[1] > 0 && data[(width - 1) * 4 + 1] === 0, '乾くのは西端の草だけ');
  assert.deepEqual(position.array, heights);
  for (let z = 0; z < world.height; z++) world.tiles[z * world.width].moisture = .7;
  assert.deepEqual(draw().color.array, wet);
  assert.equal(data[1], 0);
});

test('雪が草房と浅いくぼみを覆い、深い池を残し、雪解けで元の草地に戻る', t => {
  const world = createWorld({ season: 'winter' });
  for (const tile of world.tiles) if (tile.terrain === 'land') tile.puddle = 1;
  const { scene, draw } = groundScene(t, world);
  const first = draw(0).color.array.slice();
  const { position, color, powder } = draw(1);
  const water = scene.children.find(mesh => mesh.geometry.type === 'PlaneGeometry' && mesh.material.transparent);
  const surface = water.geometry.attributes.position.getY(0);
  let grass = 0, shallows = 0, deep = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    if (x < 0 || z < 0 || x >= world.width || z >= world.height) continue;
    if (first[i * 4 + 3] > 0) grass++;
    assert.equal(color.getW(i), 0);
    const depth = surface - position.getY(i);
    if (depth > 0 && depth < .02) {
      assert.ok(powder.getX(i) > .5);
      shallows++;
    } else if (depth > .2) {
      assert.equal(powder.getX(i), 0);
      deep++;
    }
  }
  assert.ok(grass && shallows && deep);
  assert.deepEqual(draw(0).color.array, first);
});
