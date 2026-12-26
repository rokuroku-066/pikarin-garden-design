import * as THREE from '../../vendor/three.module.js';
import { seasonInfo } from '../../simulation/time.js';
import { seasonBlend } from '../seasons.js';
import { batch, fraction, point, radial, tau } from './botany.js';

// 各季節の広葉樹と針葉樹。それぞれで日陰から日なたまでの色を持つ。
const foliage = [
  [0x346339, 0x8eae3f, 0x164e43, 0x568454],
  [0x1d553e, 0x6d9638, 0x123e37, 0x437447],
  [0x98361d, 0xe6ac31, 0x204942, 0x5e753b],
  [0x37534a, 0x937245, 0x163d3b, 0x466858],
].map(season => season.map(c => new THREE.Color(c)));
const snow = new THREE.Color(0xdfedf7);
const up = point(0, 1, 0);

// 広葉樹の分岐の高さ、枝の張り出しと上に向かって細くなる割合。
const crowns = [
  { seed: 716, fork: .24, top: .74, reach: .36, taper: .67, rise: .08, spray: .135 },
  { seed: 719, fork: .38, top: .69, reach: .42, taper: .75, rise: .13, spray: .14 },
  { seed: 718, fork: .17, top: .9, reach: .21, taper: .7, rise: .13, spray: .12 },
];
const shrub = { seed: 391, reach: .52, taper: .67, spray: .32 };

// 株元を原点にして幹・枝と葉の房を一度だけ組み立てる。遠景の葉は折り目を残して面数を抑える。
function plant(scene, crown) {
  const tall = crown !== shrub;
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
  // 葉脈で折った二面だけで一枚の葉または針葉の小房を表す。
  function blade(origin, angle, length, rise, width, twist, light) {
    const at = leaves.length / 3;
    const left = radial(origin, angle, length * .48, rise * .48 + width * .48);
    const right = radial(origin, angle, length * .63, rise * .63 + width * .35);
    origin.toArray(leaves, leaves.length);
    radial(left, angle + Math.PI / 2, -width, -width * twist).toArray(leaves, leaves.length);
    radial(right, angle + Math.PI / 2, width * .93, width * twist).toArray(leaves, leaves.length);
    radial(origin, angle, length, rise).toArray(leaves, leaves.length);
    for (const value of [.46, .95, 1.08, 1.26]) {
      const tone = light * value;
      colors.push(tone * (.64 + .36 * value), tone, tone * (1.13 - .17 * value));
    }
    faces.push(at, at + 1, at + 3, at, at + 3, at + 2);
  }
  const root = point(0, -.035, 0);
  function broadleaf() {
    const fork = tall ? point(.042, crown.fork, -.013) : root;
    const top = tall ? point(-.031, crown.top, -.03) : root;
    if (tall) {
      limb(root, fork, .038);
      limb(fork, top, .024);
    }
    const limbs = tall ? 12 : 7;
    for (let i = 0; i < limbs; i++) {
      const angle = i * 2.4 + .44 * random(i, 8), level = i / limbs;
      const start = fork.clone().lerp(top, level);
      const reach = crown.reach * (.63 + .67 * random(i, 5)) * (1 - level * crown.taper);
      const end = radial(start, angle, reach, (tall ? crown.rise : .24 + level * .49) + .16 * random(i, 6));
      const joint = radial(start, angle + .28, reach * .61, (end.y - start.y) * .4);
      limb(start, joint, tall ? .023 : .017);
      limb(joint, end, .012);
      for (let j = 0; j < (tall ? 5 : 3); j++) {
        const turn = angle + j * 2.4;
        const tip = radial(end, turn, tall ? .145 : .21, random(i, j) * .175 - .035);
        limb(end, tip, .008);
        for (let k = 0; k < 15; k++) {
          const id = (i * 5 + j) * 15 + k;
          const origin = end.clone().lerp(tip, .12 + .88 * random(id, 7));
          const length = crown.spray * (.63 + .49 * random(id, 1));
          const shade = (.7 + random(id, 4) * .46) * (.31 + origin.y * .94);
          blade(origin, turn + k * 2.4, length, length * (random(id, 2) * 1.42 - .73),
            length * (.24 + .18 * random(id, 3)), random(id, 5) - .5, shade);
        }
      }
    }
  }
  // 幹に沿った段ごとに枝の数と向きを変え、枝の左右へ針葉の房を交互に下ろす。
  function conifer() {
    const top = point(.014, 1.14, -.02);
    limb(root, top, .021);
    for (let i = 0; i < 10; i++) {
      const count = 7 - Math.floor(i / 3);
      for (let j = 0; j < count; j++) {
        const id = i * 7 + j, level = (i + .72 * random(id, 1)) / 10;
        const start = root.clone().lerp(top, .22 + level * .8);
        const angle = i * 2.4 + j * tau / count + .35 * random(id, 2);
        const span = (.026 + .29 * (1 - level)) * (.72 + .35 * random(id, 3));
        const end = radial(start, angle, span, .009 - span * (.11 + .38 * random(id, 4)));
        limb(start, end, .004 + span * .025);
        for (let k = 0; k < 12; k++) {
          const t = k / 12, n = id * 12 + k;
          const origin = start.clone().lerp(end, t);
          const size = (.044 + span * .63) * (1 - t * .52);
          const side = k % 2 ? 1 : -1;
          blade(origin, angle + side * (.4 + .83 * random(n, 11)), size,
            size * (.55 - random(n, 12) * 1.4) + .055 * level, size * .4, side * .27,
            (.58 + .54 * level + .27 * t) * (.8 + .35 * random(n, 13)));
        }
      }
    }
  }
  if (crown.conifer) conifer();
  else broadleaf();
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
  return { branches, leaf, radius, height, bounds, castsShadow: false, palette: crown.conifer ? 2 : 0 };
}

// 庭の四辺を囲む格子から株元をずらし、角でも林の密度が変わらないようにする。
function woodland(width, height, trees, pine, bushes) {
  const plants = [];
  for (const tall of [false, true]) {
    const step = tall ? 4.6 : 1.84;
    const reach = tall ? 21 : 10;
    for (let i = -reach; i < width + reach; i += step) for (let j = -reach; j < height + reach; j += step) {
      const random = k => fraction(k, Math.round(i * 20), Math.round(j * 20));
      const x = i + random(1) * step, z = j + random(2) * step;
      const gap = Math.hypot(Math.max(0, -x, x - width), Math.max(0, -z, z - height));
      if (gap < (tall ? 8.5 : 1.6) || gap > reach) continue;
      // 林縁の茂みに若木を交ぜ、奥ほど背の高い針葉樹を増やす。
      const growth = THREE.MathUtils.smoothstep(gap, 1, reach);
      let group = bushes, stature = .64 + growth * 1.34;
      if (tall || random(10) < .62 * THREE.MathUtils.smoothstep(gap, 4, 9)) {
        const evergreen = random(9) < (tall ? .22 + .31 * THREE.MathUtils.smoothstep(gap, 12, 20) : .63);
        group = evergreen ? pine : trees[Math.floor(random(8) * trees.length)];
        stature = tall ? 3.7 + growth * (evergreen ? 5.5 : 4) : 1.6 + growth * 2.4;
      }
      const size = stature * (.57 + random(3) * .76);
      const breadth = size * (.72 + .62 * random(4));
      plants.push({ group, root: point(x, 0, z), scale: point(breadth, size, breadth),
        halfHeight: group.height * size / 2, radius: group.radius * breadth,
        bark: group === bushes ? 0x656032 : 0x624a34, light: .65 + .55 * random(5), tone: random(7) * (tall ? .8 : 1),
        turn: new THREE.Quaternion().setFromAxisAngle(up, tau * random(6)) });
    }
  }
  return plants;
}

export function createHorizon(scene, sun) {
  const trees = crowns.map(crown => plant(scene, crown)), bushes = plant(scene, shrub);
  const pine = plant(scene, { seed: 614, conifer: true });
  const groups = [...trees, pine, bushes];
  const palette = foliage[0].map(c => c.clone()), color = new THREE.Color(), scale = point();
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
      plants ??= woodland(world.width, world.height, trees, pine, bushes);
      const season = seasonInfo(world);
      for (const [i, tint] of palette.entries()) {
        tint.copy(foliage[season.index][i]).lerp(foliage[(season.index + 1) % 4][i], seasonBlend(season.progress));
        tint.lerp(snow, world.seasons.snow * (.27 + i % 2 * .45));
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
        color.lerpColors(palette[group.palette], palette[group.palette + 1], tone);
        group.leaf.add(root, turn, scale, color, light);
      }
    }
    for (const group of groups) {
      group.branches.finish(group.castsShadow);
      group.leaf.finish(group.castsShadow);
    }
  };
}
