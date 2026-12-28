import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/vendor/three.module.js';
import { createWorld } from '../../src/simulation/world.js';
import { seasonInfo } from '../../src/simulation/time.js';
import { treeAppearance } from '../../src/rendering/tree-appearance.js';
import { gardenSceneLayout } from '../../src/rendering/scene-layout.js';
import { createCamera, mapCamera, projectScene, residentPositions } from '../../src/rendering/three/camera.js';
import { createGround } from '../../src/rendering/three/ground.js';
import { createGroundDetails } from '../../src/rendering/three/meadow-details.js';
import { createHorizon } from '../../src/rendering/three/horizon.js';
import { createSky, skyState, sunDirection } from '../../src/rendering/three/sky.js';
import { createGrove, flowerTip, branchTips } from '../../src/rendering/three/grove.js';
import { createPlantParts } from '../../src/rendering/three/botany.js';
import { drawHearth } from '../../src/rendering/three/campfire.js';
import { orchard } from '../../src/rendering/three/orchard.js';
import { nestLanterns } from '../../src/rendering/three/homes.js';
import { guestPosition } from '../../src/rendering/three/wildlife.js';
import { flowerLightGarden } from '../support/flower-light-fixtures.js';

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

test('遠景は同じ構図で再転送せず、影の範囲が変われば画面外の株も判定し直す', () => {
  const world = createWorld(), layout = gardenSceneLayout(world);
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight();
  const horizon = createHorizon(scene, sun);
  const setting = { world, layout, focus: layout.figures[0], residents: residentPositions(world, layout) };
  const frame = { world, ...createCamera()(setting, { watch: true }, 1280, 720) };
  sun.target.position.set(frame.center.x, 0, frame.center.z);
  sun.position.set(-30, 20, -30).add(sun.target.position);
  function draw(radius) {
    const camera = sun.shadow.camera;
    Object.assign(camera, { left: -radius, right: radius, top: radius, bottom: -radius });
    camera.updateProjectionMatrix();
    horizon(frame);
    return scene.children.reduce((sum, mesh) => sum + mesh.count, 0);
  }
  const wide = draw(95);
  const original = describeScene(scene);
  const versions = () => scene.children.map(m => [m.instanceMatrix.version, m.instanceColor.version]);
  const first = versions();
  draw(95);
  assert.deepEqual(versions(), first);
  const narrow = draw(1);
  assert.ok(narrow > 0 && narrow < wide);
  assert.ok(scene.children.every(m => !m.castShadow));
  assert.ok(draw(7) > narrow, '画面外でも影を落とす株は残す');
  assert.ok(scene.children.some(m => m.castShadow));
  draw(95);
  assert.deepEqual(describeScene(scene), original);
});

test('朝昼夕の影は分や tick の境目も同じ歩幅で動き、深夜の時刻の折り返しで飛ばない', () => {
  const world = createWorld();
  function shadow(fraction) {
    const { arc, altitude } = skyState(world, fraction);
    const light = sunDirection(new THREE.Vector3(), arc, altitude);
    return new THREE.Vector2(-light.x / light.y, -light.z / light.y);
  }
  for (const tick of [31, 701, 1311]) {
    world.tick = tick;
    const start = shadow();
    const end = shadow(1);
    const step = start.distanceTo(end) / 4;
    assert.ok(step > 0);
    let previous = start;
    for (const fraction of [.25, .5, .75, 1]) {
      const next = shadow(fraction);
      assert.ok(Math.abs(previous.distanceTo(next) / step - 1) < .02);
      previous = next;
    }
    assert.deepEqual(shadow(), start);
    world.tick++;
    assert.deepEqual(shadow(), end);
  }
  world.tick = 1799;
  assert.deepEqual(shadow(.99), shadow(1));
});

test('視点の平行移動で同じ地点の影が画素の端数だけずれない', () => {
  const world = createWorld(), scene = new THREE.Scene();
  const sky = createSky(scene);
  const sun = scene.children.find(light => light.isDirectionalLight && light.castShadow);
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, time: 0, residents: residentPositions(world, layout), focus: layout.figures[0] };
  const camera = createCamera();
  function sample(x, y) {
    const view = camera(frame, { center: { x, y } }, 1280, 720);
    sky({ ...frame, ...view, ...skyState(world, .5) });
    const uv = new THREE.Vector3(15, 0, 14).applyMatrix4(sun.shadow.matrix);
    return new THREE.Vector2(uv.x, uv.y).multiply(sun.shadow.mapSize);
  }
  for (const tick of [30, 700, 1660]) {
    world.tick = tick;
    const before = structuredClone(world);
    const shift = sample(15.24, 14.37).sub(sample(15, 14));
    assert.ok(shift.length() > 1);
    assert.ok(shift.distanceTo(shift.clone().round()) < 1e-8);
    assert.deepEqual(world, before);
  }
});

test('雨の降り始めと雨上がりは、日差しと雨筋を表示時刻に合わせて徐々に変える', () => {
  const world = createWorld(), scene = new THREE.Scene();
  const sky = createSky(scene), layout = gardenSceneLayout(world);
  const frame = { world, layout, time: 0, residents: residentPositions(world, layout), focus: layout.figures[0] };
  const view = createCamera()(frame, { watch: true }, 1280, 720);
  const rain = scene.children.find(mesh => mesh.isLineSegments);
  const sun = scene.children.find(light => light.isDirectionalLight && light.castShadow);
  let previous;
  function draw(tick, fraction = 0) {
    world.tick = tick;
    const state = skyState(world, fraction, previous);
    sky({ ...frame, ...view, ...state });
    previous = state.weather;
    return { rain: state.weather.rain, opacity: rain.visible ? rain.material.opacity : 0,
      sun: sun.intensity, fog: scene.fog.far };
  }
  const clear = draw(399, 1);
  world.weather = 'rain';
  world.diary.push({ tick: 400, type: 'weather' });
  assert.deepEqual(draw(400), clear);
  const drizzle = draw(404);
  const before = structuredClone(world);
  const during = draw(404, .5);
  assert.deepEqual(draw(404, .5), during);
  assert.deepEqual(world, before);
  const downpour = draw(412);
  assert.equal(clear.rain, 0);
  assert.equal(downpour.rain, 1);
  for (const key of ['rain', 'opacity']) {
    assert.ok(clear[key] < drizzle[key] && drizzle[key] < during[key] && during[key] < downpour[key]);
  }
  for (const key of ['sun', 'fog']) {
    assert.ok(clear[key] > drizzle[key] && drizzle[key] > during[key] && during[key] > downpour[key]);
  }
  assert.equal(draw(800).rain, 1, '雨が続けば薄くならない');
  world.weather = 'cloudy';
  world.diary.push({ tick: 1200, type: 'weather' });
  assert.equal(draw(1206).rain, .5, '数 tick まとめて進めても雨上がりの途中を描く');
  assert.equal(draw(1212).opacity, 0);
  world.weather = 'rain';
  assert.equal(skyState(world).weather.rain, 1, '再開直後は現在の天気で描く');
  world.config.season = 'winter';
  assert.equal(draw(1213).opacity, 0, '雪に雨筋を重ねない');
});

test('奥の林の霧が空とつながり、天気と積雪に応じて色や見通しが変わる', () => {
  const world = createWorld({ season: 'winter' }), scene = new THREE.Scene();
  const sky = createSky(scene);
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, time: 0, residents: residentPositions(world, layout), focus: layout.figures[0] };
  const view = createCamera()(frame, { watch: true }, 1280, 720);
  function draw(weather, snow = 0) {
    world.weather = weather;
    world.seasons.snow = snow;
    const before = structuredClone(world);
    sky({ ...frame, ...view, ...skyState(world) });
    assert.deepEqual(world, before);
    assert.ok(scene.fog.color.equals(scene.background));
    assert.ok(scene.fog.near > view.distance);
    return { color: scene.background.clone(), far: scene.fog.far };
  }
  world.tick = 600;
  const sun = draw('sunny'), rain = draw('rain'), snow = draw('rain', 1);
  assert.ok(sun.far > rain.far);
  assert.ok(snow.color.b > rain.color.b);
  assert.deepEqual(draw('sunny'), sun);
  world.tick = 1800;
  assert.ok(draw('sunny').color.b < sun.color.b);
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

test('寝顔の脇に家の子の数だけ灯りを掛け、離れた子の光は残さない', () => {
  const world = createWorld(), nest = world.nest;
  Object.assign(nest, { repairs: 1, leaves: .48, twigs: .32 });
  world.tick = 1800;
  Object.assign(world.character, { x: nest.x, y: nest.y, light: 55 });
  const first = world.characters[0];
  for (let count = 1; count <= 5; count++) {
    if (count > 1) world.characters.push({ ...first, id: count });
    const lamps = nestLanterns(world, nest);
    assert.equal(lamps.length, count);
    const offsets = lamps.map(lamp => lamp.center.x - nest.x - .5);
    assert.ok(offsets[0] < 0 && (count === 1 || offsets.at(-1) > 0));
    assert.ok(offsets.every((x, i) => Math.abs(x) > .6 && (!i || x - offsets[i - 1] > .25)));
    assert.ok(lamps.every(lamp => lamp.glow > 0 && lamp.top.y > lamp.center.y));
  }
  world.character.x += 3;
  assert.ok(nestLanterns(world, nest).every(lamp => lamp.glow === 0));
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

test('小花は足元から手元の高さに咲き、成木の主枝は成体の背丈の約2倍に伸びる', () => {
  const world = createWorld();
  const height = () => residentPositions(world, gardenSceneLayout(world))[0].size;
  const adult = height();
  world.characters[0].ageTicks = 0;
  assert.equal(height(), adult * .55);
  const flower = world.flowers.find(f => f.phase === 'bloom');
  const tree = world.trees[0];
  for (const h of [0, .5, 1]) {
    const plant = { ...flower, heritage: { ...flower.heritage, height: h } };
    const tip = flowerTip(plant);
    assert.ok(tip.y > .2 * adult && tip.y < .4 * adult);
    assert.ok(flowerTip({ ...plant, phase: 'sprout', progress: .5 }).y < tip.y);
    const sapling = { ...tree, branches: null, growth: .1, heritage: { ...tree.heritage, height: h } };
    const mature = { ...sapling, growth: 1 };
    const branch = branchTips(mature)[0];
    assert.ok(branchTips(sapling)[0].y < height());
    assert.ok(branch.y > 1.9 * adult && branch.y < 2.5 * adult);
    assert.equal(branchTips({ ...mature, giant: 1 })[0].y, 2 * branch.y);
  }
});

test('親子は同じ樹形と季節色を持ち、受け継いだ背丈・広がり・葉幅で房が変わる', () => {
  const world = createWorld(), season = seasonInfo(world);
  const parent = world.trees[0], form = treeAppearance(parent, season);
  const child = { ...world.trees[1], heritage: { ...parent.heritage, generation: 1 } };
  assert.deepEqual(treeAppearance(child, season), form);
  for (const [trait, key] of [['height', 'rise'], ['branchSpread', 'spread'], ['leafWidth', 'leafWidth']]) {
    child.heritage[trait] = 1;
    assert.ok(treeAppearance(child, season)[key] > form[key]);
  }
  const colors = [0, 1, 2, 3].map(index => treeAppearance(parent, { index, progress: 0 }).light);
  assert.equal(new Set(colors).size, 4);
  assert.equal(treeAppearance(parent, { index: 3, progress: 1 }).light, colors[0]);
});

test('同じ主枝から七つの樹形が育ち、葉の房を選べて全景にしても実と枝先が動かない', t => {
  const world = createWorld(), grove = createGrove(new THREE.Scene());
  t.after(grove.dispose);
  const tree = world.trees[0], { x, y } = tree;
  Object.assign(tree, { growth: 1, fruit: 3.4 });
  for (const branch of tree.branches) branch.length = 1;
  world.trees = [tree];
  const layout = gardenSceneLayout(world), center = { x: x + .5, z: y + .5 };
  const camera = new THREE.PerspectiveCamera(45, 1.6, .1, 100);
  camera.position.set(center.x, 3, center.z + 9);
  camera.lookAt(center.x, 3, center.z);
  camera.updateMatrixWorld();
  const tips = branchTips(tree);
  function draw(view) {
    const frame = { world, layout, center, camera: view, range: 16, distance: 9, residents: [], targets: [] };
    grove.update(frame);
    return frame.targets.filter(p => p.tile.x === x && p.tile.y === y);
  }
  const colors = new Set();
  const kinds = ['apple', 'zelkova', 'birch', 'willow', 'yew', 'oak', 'rowan'];
  const shapes = kinds.map((kind, family) => {
    tree.heritage.family = family;
    world.tick++;
    const before = structuredClone(world);
    const appearance = treeAppearance(tree, seasonInfo(world));
    assert.equal(appearance.kind, kind);
    colors.add(appearance.light);
    const targets = draw(camera);
    const top = targets.reduce((a, b) => a.y > b.y ? a : b);
    const width = Math.max(...targets.map(p => Math.abs(p.x - center.x)));
    const view = projectScene({ camera, layout, targets, residents: [], distance: 9 }, 1280, 800);
    const pixel = new THREE.Vector3().copy(top).project(camera);
    assert.deepEqual(view.pick((1 + pixel.x) * 640, (1 - pixel.y) * 400).tile, { x, y });
    assert.deepEqual(draw(mapCamera(layout)), targets);
    assert.deepEqual(branchTips(tree), tips);
    assert.deepEqual(world, before);
    return { top: top.y, width };
  });
  const [apple, zelkova, birch, willow, yew, oak, rowan] = shapes;
  assert.equal(colors.size, kinds.length);
  assert.ok(birch.top > rowan.top && rowan.top > apple.top && yew.top > willow.top);
  assert.ok(zelkova.width > apple.width && oak.width > birch.width);
  world.trees = [];
  world.tick++;
  assert.deepEqual(draw(camera), []);
});

test('焚火の石と小枝、熾火は消火時に消え、同じ記録から同じ配置に戻る', t => {
  const scene = new THREE.Scene(), parts = createPlantParts(scene);
  t.after(parts.dispose);
  const fire = { x: 2, y: 2, litTick: 1200 };
  function draw(record) {
    parts.clear();
    if (record) drawHearth(parts, record, () => {});
    parts.finish();
    return describeScene(scene);
  }
  const first = draw(fire);
  assert.ok(first.length > 0);
  assert.deepEqual(draw(null), []);
  assert.deepEqual(draw(structuredClone(fire)), first);
});

test('冬もイチイは葉を保ち、落葉や遠景の簡略化で子枝や実の位置を変えない', t => {
  const scene = new THREE.Scene(), parts = createPlantParts(scene);
  t.after(parts.dispose);
  const tree = createWorld().trees[0];
  Object.assign(tree, { growth: 1, vitality: 1, fruit: 3.3 });
  for (const branch of tree.branches) branch.length = 1;
  tree.branches.push({ parent: 0, direction: 2, length: .55 });
  function draw(index, detail = 1) {
    const targets = [];
    parts.clear();
    orchard(parts, tree, { index, progress: 0, foliage: index === 3 ? .48 : 1 }, 0,
      (_, p) => targets.push(p), detail, false, []);
    parts.finish();
    for (const tip of branchTips(tree)) assert.ok(targets.some(p => p.equals(tip)));
    const triangles = scene.children.reduce((sum, { count, geometry }) =>
      sum + count * (geometry.index ?? geometry.attributes.position).count / 3, 0);
    return { targets, triangles };
  }
  for (const family of [0, 3, 4]) {
    tree.heritage.family = family;
    const before = structuredClone(tree);
    const summer = draw(1), winter = draw(3), distant = draw(1, .21);
    if (family === 4) assert.equal(winter.triangles, summer.triangles);
    else assert.ok(winter.triangles < summer.triangles);
    assert.ok(distant.triangles < summer.triangles);
    assert.deepEqual(winter.targets, summer.targets);
    assert.deepEqual(distant.targets, summer.targets);
    assert.deepEqual(draw(1), summer);
    assert.deepEqual(tree, before);
  }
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

test('手前で顔を遮る株だけを隠し、視点を回すと花の芯と選択位置が戻る', () => {
  const world = flowerLightGarden(), scene = new THREE.Scene();
  const { x, y } = world.character;
  const front = Object.assign(world.flowers[0], { x, y: y + 1 });
  world.flowers.push({ ...front, id: world.nextFlowerId++, x: x + 2 },
    { ...front, id: world.nextFlowerId++, y: y + 2, phase: 'sprout' });
  const before = structuredClone(world);
  const tips = world.flowers.map(flowerTip);
  const layout = gardenSceneLayout(world);
  const frame = { world, layout, residents: residentPositions(world, layout), focus: layout.figures[0] };
  const grove = createGrove(scene), follow = createCamera();
  function from(yaw, garden = world) {
    const targets = [];
    const view = follow(frame, { watch: true, pitch: .22, yaw }, 1280, 720);
    grove.update({ ...frame, world: garden, ...view, targets });
    return tips.map(p => targets.some(t => t.x === p.x && t.y === p.y && t.z === p.z));
  }
  assert.deepEqual(from(Math.PI), [true, true, true]);
  const first = describeScene(scene);
  assert.deepEqual(from(0), [false, true, true], '脇のつぼみと足元の芽は残す');
  const hidden = describeScene(scene);
  assert.deepEqual(from(Math.PI), [true, true, true]);
  assert.deepEqual(describeScene(scene), first);
  from(0, { ...world, flowers: world.flowers.slice(1) });
  assert.deepEqual(hidden, describeScene(scene), '隠した株の茎や花弁も残らない');
  const carrier = frame.residents[0];
  carrier.rollingFruit = tips[1].clone().add(new THREE.Vector3(0, 0, -.24));
  assert.deepEqual(from(0), [false, false, true], '実を隠す横の株も避ける');
  assert.deepEqual(from(Math.PI), [true, true, true]);
  carrier.rollingFruit = null;
  assert.deepEqual(from(0), [false, true, true], '転がり終えたら横の株が戻る');
  const z = carrier.z;
  carrier.figure.pose = { moving: true };
  carrier.z = tips[0].z;
  assert.deepEqual(from(Math.PI), [false, true, true], '歩く子の体に芯が入るときも花弁だけを残さない');
  carrier.figure.pose = { moving: false, facing: 'back' };
  assert.deepEqual(from(0), [false, true, true], '同じ位置で後ろ向きに止まっても背中を突き抜けない');
  carrier.z = z;
  assert.deepEqual(from(Math.PI), [true, true, true], '通り過ぎたら同じ株が戻る');
  assert.deepEqual(world, before);
  grove.dispose();
});

test('近くの仲間に食い込む幹は隠し、全景と隣のマスからの採取では木を残す', () => {
  const world = createWorld();
  const grove = createGrove(new THREE.Scene());
  const tree = world.trees[0];
  const x = tree.x + .5, z = tree.y + .5;
  const camera = new THREE.PerspectiveCamera();
  const center = { x: x - 2, z };
  camera.position.set(center.x, 3, z + 7);
  camera.lookAt(center.x, .8, z);
  camera.updateMatrixWorld();
  function visible(gap, view = camera, fruitTree, character = {}, moving = false) {
    const targets = [];
    const residents = [{ x: x - gap, z, size: 1.65, fruitTree, figure: { focused: false, pose: { moving } }, actor: { character } }];
    const result = grove.update({ world, center, camera: view, targets, residents, range: 16 });
    assert.equal(targets.some(t => t.tile.x === tree.x && t.tile.y === tree.y), result.visible(tree));
    return result.visible(tree);
  }
  assert.ok(visible(1));
  assert.ok(!visible(1, camera, null, { action: 'gather' }), 'かがんで拾う子の手元は空ける');
  assert.ok(visible(.9, camera, null, { action: 'gather', gatherSource: 'tree', gatherTarget: tree }));
  assert.ok(!visible(.3));
  assert.ok(visible(.3, camera, tree, {}, true), '実を採る立ち位置への補間中も対象の木は消さない');
  assert.ok(!visible(.3, camera, tree), '幹の真上で歩かずに実を採る間は体と重なる木を隠す');
  assert.ok(!visible(.3, camera, world.trees[1]));
  assert.ok(visible(.3, mapCamera(gardenSceneLayout(world))));
  assert.ok(!visible(.3));
  assert.ok(visible(1));
  grove.dispose();
});

test('横から張り出す枝が主役や隣の寝顔にかかるときだけ木と選択位置を隠す', t => {
  const world = createWorld(), grove = createGrove(new THREE.Scene());
  t.after(grove.dispose);
  const tree = world.trees[0], tip = branchTips(tree)[0];
  const center = { x: tip.x - 2.5, z: tip.z - 1.6 };
  const camera = new THREE.PerspectiveCamera();
  function view(focused, action, direction = 1, fruitTree) {
    camera.position.set(center.x, 10, center.z + 9 * direction);
    camera.lookAt(center.x, .8, center.z);
    camera.updateMatrixWorld();
    const targets = [];
    const residents = [{ x: tip.x, z: center.z, size: 1.65, actor: { character: { action } },
      figure: { focused }, fruitTree }];
    if (!focused) residents.push({ ...center, size: 1.65, figure: { focused: true },
      actor: { character: { action: 'sunbathe' } } });
    const { visible } = grove.update({ world, camera, center, targets, residents, range: 18 });
    assert.equal(targets.some(p => p.x === tip.x && p.y === tip.y && p.z === tip.z), visible(tree));
    return visible(tree);
  }
  assert.ok(view(false, 'walk'));
  assert.ok(!view(true, 'walk'));
  assert.ok(!view(false, 'sleep'));
  assert.ok(!view(false, 'sunbathe'));
  assert.ok(view(true, 'forage', 1, tree));
  assert.ok(view(false, 'sleep', -1));
});

test('灯りの支柱とひもを通り抜ける間は灯りのにじみも消え、寝床は選べる', t => {
  const world = createWorld(), grove = createGrove(new THREE.Scene());
  t.after(grove.dispose);
  const nest = world.nest;
  Object.assign(nest, { repairs: 1, leaves: .48, twigs: .32 });
  world.tick = 1800;
  const center = { x: nest.x + .5, z: nest.y + .5 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(center.x, 5, center.z + 7);
  camera.lookAt(center.x, .6, center.z);
  camera.updateMatrixWorld();
  const before = structuredClone(world);
  function draw(dx, dz, view = camera) {
    const targets = [], residents = [{ x: center.x + dx, z: center.z + dz, size: 1, figure: {} }];
    const { lanterns } = grove.update({ world, camera: view, center, targets, residents, range: 16 });
    assert.ok(targets.some(p => p.x === center.x && p.z === center.z && p.y === .17));
    return lanterns;
  }
  const first = draw(0, 0);
  assert.equal(first.length, 1);
  for (const x of [-1.55, 0, 1.55]) assert.deepEqual(draw(x, -1), []);
  assert.deepEqual(draw(0, -1, mapCamera(gardenSceneLayout(world))), first);
  assert.deepEqual(draw(0, -1), []);
  assert.deepEqual(draw(0, 0), first);
  const focus = { x: center.x, z: center.z - 3 };
  camera.position.set(focus.x, 1.3, focus.z + 7);
  camera.lookAt(focus.x, .87, focus.z);
  camera.updateMatrixWorld();
  const residents = [{ ...focus, size: 1.65, figure: { focused: true } }];
  const frame = { world, camera, center: focus, targets: [], residents, range: 16 };
  assert.deepEqual(grove.update(frame).lanterns, [], '支柱に触れなくても顔の前を通るひもは一式を隠す');
  assert.deepEqual(draw(0, 0), first);
  assert.deepEqual(world, before);
});

test('寝床の奥の子に重なる梁と屋根だけを退け、離れたら同じ姿に戻す', t => {
  const world = createWorld(), scene = new THREE.Scene(), grove = createGrove(scene);
  t.after(grove.dispose);
  const nest = world.nest;
  Object.assign(nest, { repairs: 0, leaves: 1, twigs: 1 });
  Object.assign(nest.furnishings, { frame: .24, roof: .2 });
  const center = { x: nest.x + .5, z: nest.y + .5 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(center.x, 3, center.z + 7);
  camera.lookAt(center.x, .6, center.z);
  camera.updateMatrixWorld();
  function draw(dz, view = camera) {
    const targets = [], residents = [{ x: center.x, z: center.z + dz, size: 1.65, figure: {} }];
    grove.update({ world, camera: view, center, targets, residents, range: 16 });
    assert.ok(targets.some(p => p.x === center.x && p.z === center.z && p.y === .17));
    return scene.children.filter(m => m.visible).reduce((sum, m) => sum + m.count, 0);
  }
  const first = draw(0);
  assert.ok(draw(-1) < first);
  const map = mapCamera(gardenSceneLayout(world));
  assert.equal(draw(-1, map), draw(0, map));
  assert.ok(draw(-1) < first);
  assert.equal(draw(0), first);
});

test('寝床に隣接する果樹は根元だけを外へ寄せ、枝先と選べるマスを変えない', t => {
  const world = createWorld(), grove = createGrove(new THREE.Scene());
  t.after(grove.dispose);
  const tree = Object.assign(world.trees[0], { growth: 1, giant: .8 });
  const tip = branchTips(tree)[0];
  const camera = mapCamera(gardenSceneLayout(world));
  function draw(x) {
    Object.assign(world.nest, { x, y: tree.y, leaves: 1 });
    world.tick++;
    const targets = [];
    grove.update({ world, camera, center: tip, range: 16, targets, residents: [] });
    const hits = targets.filter(p => p.tile.x === tree.x && p.tile.y === tree.y);
    assert.ok(hits.some(p => p.x === tip.x && p.y === tip.y && p.z === tip.z));
    return hits[0];
  }
  const original = draw(tree.x - 3);
  assert.ok(draw(tree.x - 1).x > original.x);
  assert.ok(draw(tree.x + 1).x < original.x);
  assert.deepEqual(draw(tree.x - 3), original);
});

test('紹介中のカエルを隠す見張り台だけを外し、跳躍後や紹介終了時に選択位置を戻す', () => {
  const world = createWorld();
  const grove = createGrove(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(18.5, 2.5, 21);
  const site = { kind: 'lookout', x: 18, y: 13, parts: [{}, {}, {}], materialTraits: { branchSpread: .5 }, renovations: [] };
  world.settlements.push(site, { ...site, x: 21 });
  world.outings.guest = { kind: 'frog', from: { x: 18, y: 13 }, x: 18, y: 12, moved: 0 };
  world.tick = 2;
  const before = structuredClone(world);
  const mid = guestPosition(world, 1);
  assert.ok(mid.z > 12.5 && mid.z < 13.5 && mid.y > .4);
  function draw(watchedGuest, view = camera) {
    const targets = [];
    grove.update({ world, camera: view, center: mid, targets, residents: [], range: 16, watchedGuest });
    return targets.filter(t => t.radius === 1.07).map(t => t.tile.x);
  }
  assert.deepEqual(draw(mid), [21]);
  assert.deepEqual(draw(mid, mapCamera(gardenSceneLayout(world))), [18, 21]);
  assert.deepEqual(draw({ ...mid, z: 15 }), [21], '階段の途中も遮らない');
  assert.deepEqual(draw({ ...mid, z: 17 }), [18, 21]);
  assert.deepEqual(draw(mid), [21]);
  assert.deepEqual(draw(), [18, 21]);
  assert.deepEqual(world, before);
  grove.dispose();
});

test('種と落ちた実はマス内に散らし、順序を入れ替えても同じ位置を選べる', () => {
  const world = createWorld(), grove = createGrove(new THREE.Scene());
  const camera = mapCamera(gardenSceneLayout(world));
  const seeds = [{ x: 2, y: 3, heritage: { family: 0 } }, { x: 3, y: 3, heritage: { family: 52 }, fruit: true },
    { x: 4, y: 3, heritage: { family: 52 } }];
  function draw(seeds) {
    const targets = [];
    grove.update({ world: { ...world, seeds }, camera, center: { x: 24, z: 18 }, targets, range: 36, residents: [] });
    return targets.filter(t => t.radius === .2);
  }
  const samples = draw(seeds);
  assert.equal(samples.length, 3);
  assert.equal(new Set(samples.map(p => p.z)).size, 3);
  for (const p of samples) assert.deepEqual(p.tile, { x: Math.floor(p.x), y: Math.floor(p.z) });
  assert.deepEqual(draw(seeds.toReversed()), samples.toReversed());
  assert.deepEqual(draw([]), []);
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

// ほかの下草や小枝を除き、各マスの株が占める範囲を測る。
function undergrowthScene(t, seed) {
  const world = createWorld({ seed }), scene = new THREE.Scene();
  const details = createGroundDetails(scene, { value: 0 }, null);
  t.after(details.dispose);
  for (const tile of world.tiles) Object.assign(tile, { terrain: 'land', grass: 0, twigs: 0, plume: null });
  function draw(garden, camera = new THREE.PerspectiveCamera()) {
    details.update({ world: garden, camera, center: { x: 20, z: 18 } });
    const plants = new Map();
    for (const mesh of scene.children) for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const bounds = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(matrix);
      const { min, max } = bounds;
      assert.equal(Math.floor(min.x), Math.floor(max.x));
      assert.equal(Math.floor(min.z), Math.floor(max.z));
      const index = Math.floor(min.z) * world.width + Math.floor(min.x);
      if (!plants.has(index)) plants.set(index, new THREE.Box3());
      plants.get(index).union(bounds);
    }
    return plants;
  }
  return { world, draw };
}

test('並んだキノコと保水草はマス内で姿が異なり、隣の株が消えても位置を保つ', t => {
  const { world, draw } = undergrowthScene(t);
  const indices = [17, 18, 19].map(y => y * world.width + 20);
  const grass = { index: 20 * world.width + 20, kind: 'grass', water: .5 };
  world.landscape.patches = [...indices.map(index => ({ index, kind: 'mushroom' })), grass];
  const before = structuredClone(world);
  const plants = draw(world);
  assert.equal(plants.size, 4);
  assert.equal(new Set(indices.map(i => plants.get(i).max.x)).size, 3);
  assert.equal(new Set(indices.map(i => plants.get(i).max.y)).size, 3);
  assert.deepEqual(draw(structuredClone(world), new THREE.OrthographicCamera()), plants);
  assert.deepEqual(world, before);
  world.landscape.patches.shift();
  plants.delete(indices[0]);
  assert.deepEqual(draw(world), plants);
});

test('焚火の周りだけ下草や小枝を隠し、消火したら同じ場所に戻す', t => {
  const { world, draw } = undergrowthScene(t);
  const center = 18 * world.width + 20, diagonal = center + world.width + 1, side = center + 2;
  world.tiles[center - 1].twigs = .46;
  world.landscape.patches = [center, diagonal, side].map(index => ({ index, kind: 'grass', water: .5 }));
  const plants = draw(world);
  assert.equal(plants.size, 4);
  world.tick++;
  world.campfire = { x: 20, y: 18, litTick: world.tick };
  const before = structuredClone(world);
  const visible = new Map([[side, plants.get(side)]]);
  assert.deepEqual(draw(world), visible);
  assert.deepEqual(draw(world, new THREE.OrthographicCamera()), visible);
  assert.deepEqual(world, before);
  world.tick++;
  world.campfire = null;
  assert.deepEqual(draw(world), plants);
});

test('寝床や宝物台を突き抜ける株だけを隠し、移転後は同じ場所に戻す', t => {
  const { world, draw } = undergrowthScene(t, '紅葉');
  const center = 10 * world.width + 18;
  const left = center + world.width - 1, right = left + 2, side = center - 2;
  world.landscape.patches = [...[center, left, right].map(index => ({ index, kind: 'grass', water: .5 })),
    { index: side, kind: 'mushroom' }];
  const plants = draw(world);
  assert.equal(plants.size, 4);
  Object.assign(world.nest, { x: 18, y: 10 });
  world.treasures.items.push({ kind: 'leaf', tick: 0 });
  world.tick++;
  const before = structuredClone(world);
  assert.deepEqual(draw(world), new Map([[right, plants.get(right)], [side, plants.get(side)]]));
  assert.deepEqual(world, before);
  world.abandonedNests.push(structuredClone(world.nest));
  world.nest.x -= 2;
  world.tick++;
  const moved = draw(world);
  assert.ok(!moved.has(center) && !moved.has(side), '旧居の敷き葉と新居のキノコも重ねない');
  assert.deepEqual(moved.get(left), plants.get(left), '旧居の宝物台がなくなると株が戻る');
  world.abandonedNests.length = 0;
  world.nest.y += 4;
  world.tick++;
  assert.deepEqual(draw(world), plants);
});
