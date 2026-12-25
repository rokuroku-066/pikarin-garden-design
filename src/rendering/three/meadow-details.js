import * as THREE from '../../vendor/three.module.js';
import { hashString } from '../../core/random.js';
import { clamp } from '../../core/config.js';
import { PRINT_TICKS } from '../../simulation/seasons.js';
import { seasonInfo, daylight } from '../../simulation/time.js';
import { ripePlume } from '../../simulation/plumes.js';
import { cloverExclusions, pathClover } from '../path-clover.js';
import { visiblePlume } from '../plumes.js';
import { lilyPad } from '../lily-pads.js';
import { hash } from '../pixels.js';
import { batch, fraction, point, radial, tau } from './botany.js';

// 地形の小物は同材質をまとめて描画。地図を見下ろすときは株の印象が残る大きさに絞る。
function parts(scene, clock) {
  function lit() {
    const material = new THREE.MeshLambertMaterial();
    // 長い茎と穂の粒を、同じ位置・同じ風でしならせる。石や地面の跡は動かさない。
    material.onBeforeCompile = shader => {
      shader.uniforms.clock = clock;
      shader.vertexShader = 'uniform float clock;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        vec4 fieldPos = instanceMatrix * vec4(transformed, 1.);
        float stem = max(0., fieldPos.y - .25);
        float wave = sin(fieldPos.x * 1.35 + fieldPos.z * .83 - clock * 1.7);
        fieldPos.x += stem * stem * .19 * wave;
        vec4 mvPosition = modelViewMatrix * fieldPos;
        gl_Position = projectionMatrix * mvPosition;
      `);
    };
    return material;
  }
  const seed = batch(scene, new THREE.SphereGeometry(1, 7, 5), lit(), 768, false);
  const stick = batch(scene, new THREE.CylinderGeometry(.72, 1, 1, 5), lit(), 384, false);
  const disk = new THREE.CircleGeometry(1, 22, .12, tau - .24).rotateX(-Math.PI / 2);
  const colors = [1.2, 1.3, 1.1];
  for (let i = 0; i < disk.attributes.position.count - 1; i++) {
    disk.attributes.position.setY(i + 1, .009 + .006 * Math.cos(i * .83));
    const rib = i % 2 ? .89 : .77;
    colors.push(rib, rib, rib);
  }
  disk.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  disk.computeVertexNormals();
  const pad = batch(scene, disk, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 42 }), 64, false);
  const grains = batch(scene, new THREE.SphereGeometry(1, 5, 3), lit(), 128, false);
  const batches = [seed, stick, pad, grains];
  const rotation = new THREE.Quaternion(), euler = new THREE.Euler();
  const size = point(), delta = point(), middle = point(), up = point(0, 1, 0);
  const tilt = (yaw, rise = 0) => rotation.setFromEuler(euler.set(-rise, yaw, 0, 'YXZ'));
  return {
    clear() { for (const b of batches) b.clear(); },
    finish() { for (const b of batches) b.finish(); },
    dispose() { for (const b of batches) b.dispose(); },
    oval(p, color, x, y, z, yaw = 0, rise = 0) {
      (x < .04 ? grains : seed).add(p, tilt(yaw, rise), size.set(x, y, z), color);
    },
    twig(p, q, color, r) {
      const length = delta.subVectors(q, p).length();
      if (length === 0) return;
      stick.add(middle.lerpVectors(p, q, .5), rotation.setFromUnitVectors(up, delta.normalize()),
        size.set(r, length, r), color);
    },
    float(p, radius, yaw) {
      pad.add(p, tilt(yaw), size.set(radius, 1, radius), 0x779642);
    },
  };
}

function pond(parts, frame, x, z, h, lily) {
  const { world, camera } = frame;
  const i = (z - .5) * world.width + x - .5;
  const surface = point(x, -.021, z);
  if (lily) {
    const radius = .165 + lily.size * .054;
    const yaw = fraction(h, 8, 2) * tau;
    surface.x += (fraction(h, 3, 0) - .5) * .26;
    surface.z += (fraction(h, 3, 1) - .5) * .26;
    parts.float(surface, radius, yaw);
    if (lily.bud) {
      const center = radial(surface, yaw, radius * .64, .045);
      const opening = lily.open ? .081 : .021;
      const color = new THREE.Color(0xffc3ce);
      if (lily.glow) color.lerp(new THREE.Color(lily.glow.color), lily.glow.strength);
      for (let n = 0; n < 8; n++) {
        const a = n / 8 * tau;
        parts.oval(radial(center, a, opening, .035), color, .04, .021, .088, a,
          lily.open ? .38 : 1.3);
      }
      if (lily.open) parts.oval(center, 0xffc455, .046, .052, .046);
    }
  }
  if (camera.isOrthographicCamera) return;
  // 岸の水際にだけ小石を置く。方角は隣接する陸から決まる。
  const w = world.width;
  for (const [next, dx, dz] of [[i - w, 0, -1], [i + w, 0, 1], [i + 1, 1, 0], [i - 1, -1, 0]]) {
    if (x + dx < 0 || x + dx >= w || world.tiles[next]?.terrain !== 'land') continue;
    for (let n = 0; n < 6; n++) {
      const along = fraction(h, next, n) - .5;
      const out = .33 + fraction(h, n, next) * .39;
      const size = .052 + fraction(h, next, 7 + n) ** 2 * .145;
      const p = point(x + out * dx + along * dz, -.044 - Math.max(0, .59 - out) * .43,
        z + out * dz + along * dx);
      const stone = [0x716757, 0x887861, 0xb3a68b, 0x6f726b][hash(next, n, h) % 4];
      parts.oval(p, stone, size, size * .59, size * 1.32, along * tau);
    }
  }
}

function clover(parts, origin, h, plant) {
  const stem = radial(origin, h, .072, .18);
  parts.twig(origin, stem, 0x446630, .01);
  for (let i = 0; i < 3; i++) {
    const angle = i * tau / 3 + h;
    for (const side of [-1, 1]) {
      const yaw = angle + side * .28;
      parts.oval(radial(stem, yaw, .079, .027), 0x54833a, .044, .011, .082, yaw, .32);
    }
  }
  if (!plant.bloom) return;
  const top = radial(origin, plant.side, .19, .31);
  parts.twig(origin, top, 0x71823d, .012);
  for (let n = 0; n < 12; n++) {
    const angle = n * 2.4;
    const t = n / 12;
    parts.oval(radial(top, angle, .065 * Math.sqrt(t), .065 - t * .095),
      n < 7 ? 0xfffeed : 0xf3decf, .024, .035, .028, angle, t);
  }
}

function plume(parts, origin, h, p, reduced) {
  const ripe = ripePlume(p);
  const color = p.age > 11 ? 0xd8b579 : p.kind === 'gold' ? 0xffc454 : 0xd6d8fa;
  for (let k = 0; k < 5; k++) {
    const angle = h + k * 2.4;
    parts.oval(radial(origin, angle, .087, .13), 0x83a44d, .032, .009, .17, angle, 1.);
  }
  if (p.age < 4 || p.age > 14) return;
  for (let k = 0; k < (reduced ? 1 : 2); k++) {
    const angle = h + k * 2.5;
    const head = radial(origin, angle, .15, .62 + .28 * fraction(h, 3, 2) - k * .18);
    parts.twig(origin, head, 0x84934c, .011);
    parts.oval(head, color, .033, .033, ripe ? .14 : .11, angle, 1.29);
    if (reduced || !ripe) continue;
    for (let n = 0; n < 11; n++) {
      const p = radial(head, angle, .006 * n - .03, .021 * n - .113);
      const a = n * 2.4;
      parts.oval(radial(p, a, .027, 0), n % 3 ? color : 0xfff0c5, .016, .015, .057, a, 1.14);
    }
  }
}

function tracks(parts, cell, tick, snow, x, z, h) {
  const step = tick - cell.snowStep;
  const cold = step >= 0 && step < PRINT_TICKS && snow > 0;
  if (cell.footprints > .045 || cold) {
    const tint = cold ? new THREE.Color(0xe6ebf5).lerp(new THREE.Color(0x7893ad),
      clamp((PRINT_TICKS - step) / 50)) : new THREE.Color(0x937355).lerp(
      new THREE.Color(0x4f3825), clamp(cell.footprints * 2.4));
    const angle = h % 2 ? Math.PI / 2 : 0;
    const wet = Math.max(cell.puddle, cell.shallow);
    const base = point(x, wet > .25 ? -.049 : .007, z);
    for (const side of [-1, 1]) {
      const step = radial(base, angle + 1.17, side * .155, 0);
      parts.oval(step, tint, .083, .009, .134, angle);
    }
  }
  if (cell.twigs > .076 + fraction(h, 3, 4) * .36) {
    const wet = Math.max(cell.puddle, cell.shallow);
    const p = point(x + fraction(h, 3, 5) * .21 - .105, .021 - wet * .067,
      z + fraction(h, 4, 7) * .21 - .105);
    const length = .14 + .11 * clamp(cell.twigs) + fraction(h, 4, 9) * .075;
    const yaw = fraction(h, 7, 9) * tau;
    const q = radial(p, yaw, length, -.003);
    parts.twig(radial(p, yaw, -length * .76, .003), q, 0x664432, .024);
    parts.twig(p, radial(p, yaw + .72, .138, .018), 0x805135, .014);
    if (cell.twigs > .49) parts.twig(radial(q, yaw, -.32, .002), radial(q, yaw - 2, .19, .014), 0x755238, .018);
  }
  if (cell.leafCover > 0) for (let n = 0; n < Math.ceil(cell.leafCover * 6); n++) {
    const yaw = h + 2.4 * n;
    const p = point(x + fraction(h, 2, n) - .5, .027 + n * .004, z + fraction(h, 7, n) - .5);
    parts.oval(p, [0xc86126, 0xe9952d, 0x9c4223][n % 3], .075, .018, .152, yaw, .11);
  }
}

function undergrowth(parts, world, near) {
  for (const patch of world.landscape.patches) {
    const x = patch.index % world.width + .5;
    const z = Math.floor(patch.index / world.width) + .5;
    if (!near(x, z)) continue;
    const p = point(x, 0, z);
    if (patch.kind === 'grass') {
      for (let k = 0; k < 7; k++) {
        const yaw = k * 2.4;
        parts.oval(radial(p, yaw, .135, .14), k % 2 ? 0x357666 : 0x5fa65a, .067, .022, .216, yaw, .85);
      }
      if (patch.water > .04) parts.oval(radial(p, 2.4, .23, .29), 0xa0e6f5, .047, .055, .047);
    } else {
      parts.twig(p, point(x, .217, z), 0xffdfa0, .068);
      parts.oval(point(x, .23, z), 0xb84a2d, .199, .128, .199);
      parts.oval(point(x + .08, .339, z), 0xffe7ce, .038, .018, .042);
    }
  }
  for (const { x, y } of world.landscape.buried) {
    if (!near(x + .5, y + .5)) continue;
    parts.oval(point(x + .5, .024, y + .5), 0xab7a4e, .27, .116, .219);
  }
}

export function createGroundDetails(scene, clock) {
  const p = parts(scene, clock);
  let previous, tick, left, top, far;
  function update(frame) {
    const { world, center, camera } = frame;
    const cx = Math.floor(center.x), cz = Math.floor(center.z);
    const map = camera.isOrthographicCamera;
    if (world === previous && tick === world.tick && left === cx && top === cz && map === far) return;
    previous = world;
    left = cx;
    top = cz;
    tick = world.tick;
    far = map;
    const seed = hashString(world.config.seed);
    const { foliage } = seasonInfo(world);
    const light = daylight(world);
    const reserved = cloverExclusions(world);
    const near = (x, z) => map || (x - cx) ** 2 + (z - cz) ** 2 < 17 ** 2;
    p.clear();
    for (let i = 0; i < world.tiles.length; i++) {
      const x = i % world.width + .5, z = Math.floor(i / world.width) + .5;
      if (!near(x, z)) continue;
      const cell = world.tiles[i], h = hash(x - .5, z - .5, seed);
      if (cell.terrain === 'water') {
        pond(p, frame, x, z, h, lilyPad(world, x - .5, z - .5, h, foliage, light));
        continue;
      }
      tracks(p, cell, tick, world.seasons.snow, x, z, h);
      const plant = !reserved.has(i) && pathClover(cell, h);
      if (plant || visiblePlume(cell, i, reserved)) {
        const root = point(x + fraction(h, 1, 7) * .6 - .3, 0, z + fraction(h, 1, 8) * .6 - .3);
        if (plant) clover(p, root, h, plant);
        else plume(p, root, h, cell.plume, map);
      }
    }
    undergrowth(p, world, near);
    p.finish();
  }
  return { update, dispose: p.dispose };
}
