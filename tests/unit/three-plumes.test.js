import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { createGroundDetails } from '../../src/rendering/three/meadow-details.js';
import { createMeadow } from '../../src/rendering/three/meadow-grass.js';

test('紹介中のカタツムリの足元だけを草丈の調整先にし、全景や紹介後は解除する', t => {
  const meadow = createMeadow(null, null, { value: 0 }, 4);
  t.after(meadow.dispose);
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
  meadow.mesh.material.onBeforeCompile(shader);
  const world = createWorld();
  const guest = { x: 7.3, y: 0, z: 11.5 };
  function draw(watchedGuest, kind, camera = new THREE.PerspectiveCamera()) {
    world.outings.guest = { kind };
    meadow.update({ world, camera, center: { x: 8, z: 10 }, watchedGuest, altitude: 1, range: 12 });
    return shader.uniforms.snail.value.toArray();
  }
  assert.deepEqual(draw(guest, 'snail'), [guest.x, guest.z, 1]);
  assert.deepEqual(draw(guest, 'snail', new THREE.OrthographicCamera()), [0, 0, 0]);
  assert.deepEqual(draw(guest, 'frog'), [0, 0, 0]);
  assert.deepEqual(draw({ ...guest, x: 7.5 }, 'snail'), [7.5, guest.z, 1]);
  assert.deepEqual(draw(undefined, 'snail'), [0, 0, 0]);
});

test('来訪者を遮る手前の穂だけを隠し、同じtickで視点や紹介が変わると元に戻す', t => {
  const world = createWorld({ seed: 'watch' }), scene = new THREE.Scene();
  const details = createGroundDetails(scene, { value: 0 }, null);
  t.after(details.dispose);
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', grass: 0, twigs: 0, plume: null });
  world.landscape.patches = [];
  world.flowers = [];
  world.seeds = [];
  world.flowerSeeds = [];
  const guest = { x: 15.5, y: 0, z: 20.5 };
  const front = 22 * world.width + 15, behind = 19 * world.width + 15, side = front + 2;
  for (const i of [front, behind, side]) world.tiles[i].plume = { age: 8, kind: 'silver' };
  const before = structuredClone(world);
  const camera = new THREE.PerspectiveCamera(), map = new THREE.OrthographicCamera();
  camera.position.set(15.5, 2.5, 28);
  function draw(watchedGuest, view = camera) {
    details.update({ world, camera: view, center: guest, watchedGuest });
    const stems = new Map();
    for (const mesh of scene.children) for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const [x, y, z] = matrix.elements.slice(12);
      if (y < .2) continue; // 株元の葉を除き、茎、穂、粒を比較する。
      // 粒が隣のマスにはみ出しても、最寄りの株にまとめる。
      const index = z < 21 ? behind : x < 16.5 ? front : side;
      if (!stems.has(index)) stems.set(index, []);
      stems.get(index).push(matrix.elements);
    }
    return stems;
  }
  const all = draw();
  assert.equal(all.size, 3);
  const clear = new Map(all);
  clear.delete(front);
  assert.deepEqual(draw(guest), clear);
  assert.deepEqual(draw({ ...guest, y: .46 }), all, '跳び上がった位置で判定する');
  assert.deepEqual(draw(guest), clear);
  camera.position.set(21, 3, 20);
  assert.deepEqual(draw(guest), all);
  camera.position.set(15.5, 2.5, 28);
  assert.deepEqual(draw(guest), clear);
  assert.equal(draw(guest, map).size, 3);
  assert.deepEqual(draw(guest), clear);
  assert.deepEqual(draw(), all);
  assert.deepEqual(world, before);
});
