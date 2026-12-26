import * as THREE from '../../vendor/three.module.js';
import { seasonInfo } from '../../simulation/time.js';
import { seasonBlend } from '../seasons.js';
import { batch, fraction, point, radial, tau } from './botany.js';

const foliage = [
  [0x346339, 0x8eae3f], [0x1d553e, 0x6d9638], [0x98361d, 0xd8a539], [0x37534a, 0x937245],
].map(pair => pair.map(c => new THREE.Color(c)));
const snow = new THREE.Color(0xdfedf7);
const up = point(0, 1, 0);

// 丸い木、傘のように開く木、細く立ち上がる木。高さごとの枝の張り出しを変える。
const crowns = [
  { seed: 716, fork: .32, top: .74, reach: .34, taper: .67, rise: .085, spray: .183 },
  { seed: 719, fork: .48, top: .7, reach: .41, taper: .75, rise: .1, spray: .17 },
  { seed: 718, fork: .23, top: .96, reach: .16, taper: .79, rise: .18, spray: .145 },
];
const shrub = { seed: 391, reach: .52, taper: .67, spray: .41 };

// 株元を原点にして幹・枝と葉の房を一度だけ組み立てる。遠景の葉は折り目を残して面数を抑える。
function plant(scene, crown) {
  const tall = !!crown.fork;
  const wood = [], bark = [], leaves = [], colors = [], faces = [];
  const random = (i, k) => fraction(crown.seed, i, k);
  function limb(a, b, radius) {
    const direction = b.clone().sub(a).normalize();
    const rotation = new THREE.Quaternion().setFromUnitVectors(up, direction);
    const start = wood.length / 3, sides = radius > .03 ? 8 : 4;
    for (let i = 0; i < sides; i++) {
      const angle = tau * i / sides;
      const p = point(Math.sin(angle), 0, Math.cos(angle)).applyQuaternion(rotation);
      a.clone().addScaledVector(p, radius).toArray(wood, wood.length);
      b.clone().addScaledVector(p, radius * .58).toArray(wood, wood.length);
      const k = start + 2 * i, next = start + 2 * ((i + 1) % sides);
      bark.push(k, next, k + 1, k + 1, next, next + 1);
    }
  }
  function spray(tip, angle, radius, id) {
    for (let j = 0; j < 10; j++) {
      const k = id * 10 + j;
      const turn = angle + j * 2.4, length = radius * (.63 + .61 * random(k, 1));
      const rise = length * (random(k, 2) * 1.37 - .63), width = length * (.16 + .2 * random(k, 3));
      const shade = (.62 + random(k, 4) * .48) * (.31 + tip.y * .9);
      const twist = random(k, 5) - .5;
      const at = leaves.length / 3;
      for (const [t, side, lift, light] of [
        [0, 0, 0, .46], [.35, -1, .13, .88], [.48, 0, .08, .93], [.38, 1, .14, 1.08],
        [.74, -.78, .03, 1.07], [.71, .81, .04, 1.12], [1, 0, -.13, 1.22],
      ]) {
        const p = radial(tip, turn, t * length, rise * t + lift * length + side * width * twist);
        radial(p, turn + Math.PI / 2, side * width, 0).toArray(leaves, leaves.length);
        const value = light * shade;
        colors.push(value * (.76 + .45 * t), value, value * (1.08 - .21 * t));
      }
      for (const i of [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 5, 3, 4, 6, 2, 2, 6, 5]) faces.push(at + i);
    }
  }
  const root = point(0, -.035, 0);
  const fork = tall ? point(.042, crown.fork, -.013) : root;
  const top = tall ? point(-.031, crown.top, -.03) : root;
  if (tall) {
    limb(root, fork, .045);
    limb(fork, top, .031);
  }
  const limbs = tall ? 10 : 7;
  for (let i = 0; i < limbs; i++) {
    const angle = i * 2.4, level = i / limbs;
    const start = fork.clone().lerp(top, level);
    const reach = crown.reach * (.63 + .67 * random(i, 5)) * (1 - level * crown.taper);
    const end = radial(start, angle, reach, (tall ? crown.rise : .24 + level * .49) + .16 * random(i, 6));
    const joint = radial(start, angle + .28, reach * .61, (end.y - start.y) * .4);
    limb(start, joint, tall ? .023 : .017);
    limb(joint, end, .012);
    for (let j = 0; j < (tall ? 4 : 2); j++) {
      const turn = angle + j * 2.4;
      const tip = radial(end, turn, tall ? .115 : .18, random(i, j) * .128);
      limb(end, tip, .008);
      spray(tip, turn, crown.spray, i * 4 + j);
    }
  }
  const stems = new THREE.BufferGeometry();
  stems.setAttribute('position', new THREE.Float32BufferAttribute(wood, 3));
  stems.setIndex(bark);
  stems.computeVertexNormals();
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(leaves, 3));
  canopy.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  canopy.setIndex(faces);
  canopy.computeVertexNormals();
  const capacity = tall ? 96 : 256;
  const branches = batch(scene, stems, new THREE.MeshLambertMaterial(), capacity);
  const leaf = batch(scene, canopy, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), capacity);
  stems.computeBoundingSphere();
  canopy.computeBoundingSphere();
  const bounds = stems.boundingSphere.clone().union(canopy.boundingSphere);
  let radius = 0, height = 0;
  for (const vertices of [wood, leaves]) for (let i = 0; i < vertices.length; i += 3) {
    radius = Math.max(radius, Math.hypot(vertices[i], vertices[i + 2]));
    height = Math.max(height, vertices[i + 1]);
  }
  return { branches, leaf, radius, height, bounds, castsShadow: false };
}

// 庭の四辺を囲む格子から株元をずらし、角でも林の密度が変わらないようにする。
function woodland(width, height, trees, bushes) {
  const plants = [];
  for (const tall of [false, true]) {
    const step = tall ? 4.6 : 1.84;
    const reach = tall ? 21 : 10;
    for (let i = -reach; i < width + reach; i += step) for (let j = -reach; j < height + reach; j += step) {
      const random = k => fraction(k, Math.round(i * 20), Math.round(j * 20));
      const x = i + random(1) * step, z = j + random(2) * step;
      const gap = Math.hypot(Math.max(0, -x, x - width), Math.max(0, -z, z - height));
      if (gap < (tall ? 8.5 : 1.6) || gap > reach) continue;
      const group = tall ? trees[Math.floor(random(8) * trees.length)] : bushes;
      const growth = THREE.MathUtils.smoothstep(gap, 1, reach);
      const size = (tall ? 3.9 + growth * 3.6 : .64 + growth * 1.34) * (.57 + random(3) * .76);
      const breadth = size * (.72 + .62 * random(4));
      plants.push({ group, root: point(x, 0, z), scale: point(breadth, size, breadth),
        halfHeight: group.height * size / 2, radius: group.radius * breadth,
        bark: tall ? 0x624a34 : 0x656032, light: .65 + .55 * random(5), tone: random(7) * (tall ? .61 : 1),
        turn: new THREE.Quaternion().setFromAxisAngle(up, tau * random(6)) });
    }
  }
  return plants;
}

export function createHorizon(scene, sun) {
  const trees = crowns.map(crown => plant(scene, crown)), bushes = plant(scene, shrub);
  const groups = [...trees, bushes];
  const palette = [new THREE.Color(), new THREE.Color()], color = new THREE.Color(), scale = point();
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), bounds = new THREE.Sphere();
  const lastView = new THREE.Matrix4(), lastShadow = new THREE.Matrix4();
  const shadow = point();
  let plants, last;
  return ({ world, camera, center, yaw, pitch }) => {
    if (!camera.isOrthographicCamera) {
      // 影用のカメラは描画時に更新されるため、株を選ぶ前にも今回の光源に合わせる。
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // 同じ時刻・構図で手足や草だけが動く間は林の行列と色を再転送しない。
      if (last?.world === world && last.tick === world.tick && last.snow === world.seasons.snow
        && last.x === center.x && last.z === center.z && last.yaw === yaw && last.pitch === pitch
        && lastView.equals(matrix) && lastShadow.equals(sun.shadow.matrix)) return;
      last = { world, tick: world.tick, snow: world.seasons.snow, x: center.x, z: center.z, yaw, pitch };
      lastView.copy(matrix);
      lastShadow.copy(sun.shadow.matrix);
    } else last = null;
    for (const group of groups) {
      group.castsShadow = false;
      group.branches.clear();
      group.leaf.clear();
    }
    if (!camera.isOrthographicCamera) {
      plants ??= woodland(world.width, world.height, trees, bushes);
      const season = seasonInfo(world);
      for (const [i, tint] of palette.entries()) {
        tint.copy(foliage[season.index][i]).lerp(foliage[(season.index + 1) % 4][i], seasonBlend(season.progress));
        tint.lerp(snow, world.seasons.snow * (.27 + i * .45));
      }
      frustum.setFromProjectionMatrix(matrix);
      const shadowView = sun.shadow.getFrustum();
      shadow.subVectors(sun.target.position, sun.position);
      shadow.divideScalar(-shadow.y).setY(0);
      const shadowLength = shadow.length();
      const sin = Math.sin(yaw), cos = Math.cos(yaw), slope = Math.tan(pitch);
      for (const plant of plants) {
        const { root, group, halfHeight, radius, light, turn, tone } = plant;
        bounds.center.set(root.x, halfHeight, root.z);
        bounds.radius = Math.hypot(radius, halfHeight);
        if (!frustum.intersectsSphere(bounds)) {
          // 木が画面を出ても、その影が地面に見えている間は描画に残す。
          bounds.center.copy(root).addScaledVector(shadow, halfHeight);
          bounds.radius = radius + shadowLength * halfHeight;
          if (!frustum.intersectsSphere(bounds)) continue;
        }
        // 視線の下と脇は残し、手前で視界を遮る株だけを根元から退かす。
        const dx = root.x - center.x, dz = root.z - center.z;
        const front = sin * dx + cos * dz, side = Math.abs(cos * dx - sin * dz);
        const clearance = Math.max(-front, side - radius, (front - radius) * slope - 2 * halfHeight);
        const visible = THREE.MathUtils.smoothstep(clearance, .3, 1.4 + radius * .6);
        if (!visible) continue;
        scale.copy(plant.scale).multiplyScalar(visible);
        // 実際の幹と葉を囲む球で、画面にも影の範囲にも入らない株だけを除く。
        bounds.copy(group.bounds).applyMatrix4(matrix.compose(root, turn, scale));
        if (shadowView.intersectsSphere(bounds)) group.castsShadow = true;
        else if (!frustum.intersectsSphere(bounds)) continue;
        group.branches.add(root, turn, scale, plant.bark, light);
        color.lerpColors(palette[0], palette[1], tone);
        group.leaf.add(root, turn, scale, color, light);
      }
    }
    for (const group of groups) {
      group.branches.finish(group.castsShadow);
      group.leaf.finish(group.castsShadow);
    }
  };
}
