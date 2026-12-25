import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { gardenPoint, gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createCamera, mapCamera, mapLayout, projectScene, residentPositions } from '../../src/rendering/three/camera.js';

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
