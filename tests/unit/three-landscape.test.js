import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createCamera, mapCamera, residentPositions } from '../../src/rendering/three/camera.js';
import { createGround } from '../../src/rendering/three/ground.js';
import { createHorizon } from '../../src/rendering/three/horizon.js';
import { skyState } from '../../src/rendering/three/sky.js';
import { createGrove, flowerTip, branchTips } from '../../src/rendering/three/grove.js';

function describeScene(scene) {
  const geometry = [];
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible) return;
    const { attributes } = mesh.geometry;
    const arrays = Object.values(attributes).map(a => a.array.slice());
    if (mesh.isInstancedMesh) {
      assert.ok(mesh.count <= mesh.instanceMatrix.count);
      arrays.push(mesh.instanceMatrix.array.slice(0, mesh.count * 16),
        mesh.instanceColor.array.slice(0, mesh.count * 3));
    }
    for (const data of arrays) assert.ok(data.every(Number.isFinite), '有限の座標・色・法線を渡す');
    geometry.push(arrays);
  });
  return geometry;
}

test('四隅で回り込んでも外の林が主役を遮らず、全景から同じ木立に戻る', () => {
  const world = createWorld(), scene = new THREE.Scene();
  const horizon = createHorizon(scene, new THREE.DirectionalLight()), follow = createCamera();
  for (const x of [0, world.width - 1]) for (const y of [0, world.height - 1]) {
    Object.assign(world.character, { x, y, previousX: x, previousY: y });
    const before = structuredClone(world);
    const layout = gardenSceneLayout(world);
    const residents = residentPositions(world, layout);
    const setting = { world, layout, residents, focus: residents[0].figure };
    const render = view => {
      const frame = follow(setting, view, 1280, 720);
      horizon({ world, ...frame });
      return frame.camera;
    };
    render({});
    const first = describeScene(scene);
    assert.ok(first.length > 0);
    for (let i = 0; i < 8; i++) {
      const camera = render({ watch: true, yaw: i * Math.PI / 4 });
      const visible = scene.children.filter(mesh => mesh.visible);
      for (const h of [.25, .85, 1.45]) {
        const to = new THREE.Vector3(x + .5, h, y + .5).sub(camera.position);
        const ray = new THREE.Raycaster(camera.position, to.clone().normalize(), 0, to.length());
        assert.equal(ray.intersectObjects(visible).length, 0);
      }
    }
    horizon({ world, camera: mapCamera(layout) });
    assert.deepEqual(describeScene(scene), []);
    render({});
    assert.deepEqual(describeScene(scene), first);
    assert.deepEqual(world, before);
  }
});

test('立体の地形・植生・寝床は四季の全景と追従を往復しても同じ庭を再現する', () => {
  const scene = new THREE.Scene();
  const ground = createGround(scene), grove = createGrove(scene), camera = createCamera();
  const palettes = new Set();
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const world = createWorld({ seed: '四季の果樹園', season, terrain: 'waterside' });
    world.seasons.snow = season === 'winter' ? .8 : 0;
    const nest = world.nest;
    Object.assign(nest, { repairs: 2, twigs: 1.2, leaves: 1.2 });
    Object.assign(nest.furnishings, { pillow: .16, roof: .48, frame: .32, mat: .2 });
    const before = structuredClone(world);
    const layout = gardenSceneLayout(world);
    const setting = { world, layout, time: 0, ...skyState(world), residents: residentPositions(world, layout),
      focus: layout.figures.find(f => f.focused) };
    const frame = { ...setting, ...camera(setting, {}, 1280, 720), targets: [] };
    const map = { ...setting, camera: mapCamera(layout), range: 36,
      center: { x: world.width / 2, z: world.height / 2 }, targets: [] };
    ground.update(frame);
    grove.update(frame);
    const first = describeScene(scene);
    assert.ok(first.length > 0);
    ground.update(map);
    grove.update(map);
    const tileTarget = (item, p) => map.targets.some(t => t.tile.x === item.x && t.tile.y === item.y
      && t.radius > 0 && (!p || (p.x === t.x && p.y === t.y && p.z === t.z)));
    assert.ok(tileTarget(nest));
    for (const tree of world.trees) assert.ok(tileTarget(tree, branchTips(tree)[0]));
    for (const flower of world.flowers) assert.ok(tileTarget(flower, flowerTip(flower)));
    const terrain = scene.children.find(mesh => mesh.geometry.attributes.color?.count > world.width * world.height);
    palettes.add(terrain.geometry.attributes.color.array.slice(0, 3).join(','));
    ground.update(frame);
    const repeated = { ...frame, targets: [] };
    grove.update(repeated);
    assert.deepEqual(repeated.targets, frame.targets);
    assert.deepEqual(describeScene(scene), first);
    assert.deepEqual(world, before, '撮影と再描画で乱数・庭の記録を変えない');
  }
  assert.equal(palettes.size, 4);
  grove.dispose();
  ground.dispose();
  assert.equal(scene.children.length, 0);
});

test('長雨で草地のすべてのマスに水がたまっても、くぼみの間には地面が残る', () => {
  const scene = new THREE.Scene();
  const world = createWorld();
  const ground = createGround(scene);
  const layout = gardenSceneLayout(world);
  const setting = { world, layout, time: 0, ...skyState(world), residents: residentPositions(world, layout),
    focus: layout.figures.find(f => f.focused) };
  const frame = { ...setting, ...createCamera()(setting, {}, 1280, 720), targets: [] };
  ground.update(frame);
  const land = scene.children.find(mesh => mesh.geometry.attributes.color?.count > world.tiles.length);
  const water = scene.children.find(mesh => mesh.material.transparent && mesh.geometry.type === 'PlaneGeometry'
    && mesh.geometry.parameters.width === world.width);
  const surface = water.geometry.attributes.position.getY(0);
  const vertices = land.geometry.attributes.position;
  const submerged = () => {
    let count = 0;
    for (let i = 0; i < vertices.count; i++) if (vertices.getY(i) < surface) count++;
    return count;
  };
  const pond = submerged();
  for (const tile of world.tiles) if (tile.terrain === 'land') tile.puddle = 1;
  world.tick++;
  ground.update(frame);
  const wet = submerged();
  assert.ok(wet > pond && wet < vertices.count * .7);
  ground.dispose();
});

test('果樹の枝・幹・花の茎と編み枝が地面から大きく突き出さず、枝先が樹冠に届く', () => {
  const scene = new THREE.Scene();
  const grove = createGrove(scene);
  const world = createWorld({ seed: '枝先の小鳥' });
  const layout = gardenSceneLayout(world);
  const frame = { world, center: { x: world.width / 2, z: world.height / 2 }, range: 36,
    targets: [], camera: mapCamera(layout), residents: [] };
  grove.update(frame);
  const bounds = new THREE.Box3().setFromObject(scene);
  assert.ok(bounds.min.y > -.5 && bounds.max.y < 6, '足元と樹冠の範囲を守る');
  for (const tree of world.trees) {
    for (const tip of branchTips(tree)) assert.ok(bounds.containsPoint(tip));
  }
  grove.dispose();
});

test('同じ時刻に視点だけを回すと、手前に隠した木が枝や選択位置ごと戻る', () => {
  const world = createWorld(), scene = new THREE.Scene();
  const tree = world.trees[0];
  tree.growth = 1;
  const tip = branchTips(tree)[0];
  const center = { x: tree.x + .5, z: tree.y - 4.5 };
  const camera = new THREE.PerspectiveCamera();
  const grove = createGrove(scene);
  function from(direction) {
    camera.position.set(center.x, 2, center.z + direction * 9);
    camera.lookAt(center.x, .8, center.z);
    camera.updateMatrixWorld();
    const targets = [];
    grove.update({ camera, world, center, targets, range: 18, residents: [] });
    return targets.some(t => t.x === tip.x && t.y === tip.y && t.z === tip.z);
  }
  assert.ok(from(-1));
  assert.ok(!from(1));
  assert.ok(from(-1));
  grove.dispose();
});
