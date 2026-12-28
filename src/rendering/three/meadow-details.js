import * as THREE from '../../vendor/three.module.js';
import { hashString } from '../../core/random.js';
import { clamp } from '../../core/config.js';
import { PRINT_TICKS } from '../../simulation/seasons.js';
import { seasonInfo, daylight } from '../../simulation/time.js';
import { ripePlume } from '../../simulation/plumes.js';
import { cloverExclusions, pathClover } from '../path-clover.js';
import { visiblePlume } from '../plumes.js';
import { lilyPad } from '../lily-pads.js';
import { hash } from '../hash.js';
import { batch, fraction, point, radial, tau } from './botany.js';
import { nestFootprint } from './homes.js';

// 中央に折り目をつけ、先端がわずかにくぼむ丸い小葉。軸から三方向へ開く。
function leaflet() {
  const xyz = [], color = [], indices = [];
  const radius = [0, .27, .38, .405, .35, .22, 0];
  for (let i = 0; i < radius.length; i++) {
    const v = i / (radius.length - 1);
    for (let j = -1; j <= 1; j++) {
      const x = radius[i] * j;
      const y = .08 * Math.sin(v * Math.PI) + Math.abs(x) * .24 - .13 * v ** 4;
      xyz.push(x, y, v - (i === 6 && !j ? .08 : 0));
      const light = (.42 + v * .67) * (i === (j ? 4 : 3) ? 1.5 : 1);
      color.push(light, light, light * .91);
      const at = xyz.length / 3 - 1;
      if (i && j > -1) indices.push(at - 4, at - 1, at, at - 4, at, at - 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// 傘の上半分は丸く残し、軸につながる裏側を薄く淡い色にする。
function mushroomCap() {
  const geometry = new THREE.SphereGeometry(1, 18, 12);
  const { position } = geometry.attributes;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y < 0) {
      position.setY(i, .14 * y);
      colors.push(.94, .67, .39);
    } else {
      colors.push(.52 + .42 * y, .039 + .088 * y, .022 + .045 * y);
    }
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// 地形の小物は同材質をまとめて描画。地図を見下ろすときは株の印象が残る大きさに絞る。
function parts(scene, clock, grain) {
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
  const pebble = new THREE.SphereGeometry(1, 10, 7);
  const pebbleLight = [];
  for (let i = 0; i < pebble.attributes.position.count; i++) {
    const p = pebble.attributes.position;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 1 + .056 * Math.sin(5 * x + 3 * z) + .041 * Math.cos(11 * z - 4 * y);
    p.setXYZ(i, x * r, y * r, z * r);
    const tint = .48 + .75 * Math.max(0, y) + .12 * Math.sin(8 * x - 5 * z);
    const moss = Math.max(0, x * y) * Math.max(0, Math.sin(5 * z));
    pebbleLight.push(tint, tint + moss * .6, tint * (1 - moss * .6));
  }
  pebble.setAttribute('color', new THREE.Float32BufferAttribute(pebbleLight, 3));
  pebble.computeVertexNormals();
  const rock = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 42, map: grain, specular: 0x4a4845 });
  rock.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      'diffuseColor.rgb *= 1.28 * texture2D(map, vMapUv * .27).r;');
  };
  const stones = batch(scene, pebble, rock, 512, false);
  const leaf = batch(scene, leaflet(), new THREE.MeshPhongMaterial({
    side: THREE.DoubleSide, vertexColors: true, specular: 0x4d553e, shininess: 29,
  }), 1024, false);
  const glints = new THREE.MeshPhongMaterial({ specular: 0xffffff, shininess: 61, vertexColors: true });
  const bead = new THREE.SphereGeometry(1, 7, 5);
  const highlights = [];
  for (let i = 0; i < bead.attributes.position.count; i++) {
    const r = bead.attributes.position.getY(i);
    const x = bead.attributes.position.getX(i);
    const d = .18 + .94 * r * r + 5.6 * Math.max(0, .8 * r - .59 * x) ** 38;
    highlights.push(d, d, d);
  }
  bead.setAttribute('color', new THREE.Float32BufferAttribute(highlights, 3));
  const dew = batch(scene, bead, glints, 384, false);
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
  const caps = batch(scene, mushroomCap(), new THREE.MeshPhongMaterial({
    vertexColors: true, specular: 0x624136, shininess: 26,
  }), 64);
  const batches = [seed, stick, pad, grains, leaf, dew, stones, caps];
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
    drop(p, r) {
      dew.add(p, tilt(0), size.set(r, r * .89, r), 0xaad3c6);
    },
    cap(p, radius, height, tint) {
      caps.add(p, tilt(0), size.set(radius, height, radius), tint);
    },
    stone(p, color, radius, yaw) {
      stones.add(p, tilt(yaw, Math.sin(yaw) * .11),
        size.set(radius, radius * .66, radius * 1.38), color);
    },
    leaf(p, angle, rise, length, tint) {
      leaf.add(p, tilt(angle, rise), size.setScalar(length), tint);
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
    for (let n = 0; n < 8; n++) {
      const along = fraction(h, next, n) - .5;
      const out = .36 + fraction(h, n, next) * .42;
      const size = .053 + fraction(h, next, 7 + n) ** 2 * .182;
      const p = point(x + out * dx + along * dz, -.035 - Math.max(0, .59 - out) * .47,
        z + out * dz + along * dx);
      const stone = [0x716757, 0x887861, 0xb3a68b, 0x6f726b][hash(next, n, h) % 4];
      parts.stone(p, stone, size, along * tau);
    }
  }
}

function triplet(parts, origin, h, size, tint, damp) {
  const stem = radial(origin, h, size * .53, size * 1.02);
  parts.twig(origin, stem, 0x677e35, .009);
  for (let i = 0; i < 3; i++) {
    const yaw = i * tau / 3 + h;
    const rise = .08 + .46 * fraction(h, i, 5);
    parts.leaf(stem, yaw, rise, size, tint);
    if (damp > fraction(h, i, 6)) {
      const r = .047 + fraction(h, i, 1) * .064;
      const drop = radial(stem, yaw, size * Math.cos(rise) * .59,
        size * (Math.sin(rise) * .59 + .054 + .49 * r));
      parts.drop(drop, r * size);
    }
  }
}

function clover(parts, origin, h, plant) {
  triplet(parts, origin, h, .18, 0x54833a, .15);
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

// 来訪者の体の中心へ向かう視線と、株元から穂先までの距離を比べる。
// 視点に近いほど狭い範囲に絞り、風でしなる穂先には少し余裕を持たせる。
function guestSight(camera, guest) {
  const direction = point(guest.x, guest.y + .34, guest.z).sub(camera.position);
  const distance = direction.length();
  const ray = new THREE.Ray(camera.position, direction.normalize());
  const nearest = point(), tip = point();
  return (root, head) => {
    tip.copy(head).y += .17;
    const gap = ray.distanceSqToSegment(root, tip, nearest);
    const depth = nearest.distanceTo(camera.position);
    return depth > camera.near && depth < distance && gap < (.45 * depth / distance + .1) ** 2;
  };
}

function plume(parts, origin, h, p, reduced, hidden) {
  const ripe = ripePlume(p);
  const color = p.age > 11 ? 0xd8b579 : p.kind === 'gold' ? 0xffc454 : 0xd6d8fa;
  for (let k = 0; k < 5; k++) {
    const angle = h + k * 2.4;
    parts.oval(radial(origin, angle, .087, .13), 0x83a44d, .032, .009, .17, angle, 1.);
  }
  if (p.age < 4 || p.age > 14) return;
  for (let k = 0; k < (reduced ? 1 : 2); k++) {
    const angle = h + k * 2.5;
    const head = radial(origin, angle, .21, .69 + .32 * fraction(h, 3, 2) - k * .18);
    if (hidden && hidden(origin, head)) continue;
    const mid = radial(origin, angle, .048, head.y * .64);
    parts.twig(origin, mid, 0x84934c, .013);
    parts.twig(mid, head, 0xaab55c, .01);
    parts.oval(head, color, .024, .024, ripe ? .14 : .11, angle, 1.29);
    if (reduced || !ripe) continue;
    for (let n = 0; n < 19; n++) {
      const p = radial(head, angle, .0037 * n - .034, .013 * n - .117);
      const a = n * 2.4;
      parts.oval(radial(p, a, .027, 0), n % 3 ? color : 0xfff0c5, .014, .012, .048, a, 1.09);
      if (n % 4 === 0) parts.twig(p, radial(p, a, .059, .078), 0xfff4b1, .003);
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
}

function nearHearth(fire, x, z) {
  return fire && Math.abs(x - fire.x - .5) <= 1 && Math.abs(z - fire.y - .5) <= 1;
}

function fallenMaterials(parts, cell, x, z, h) {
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

function undergrowth(parts, world, near, seed, nests) {
  // 庭の端から端まで宝物を数え直さず、近くに下草のある寝床だけ一度調べる。
  const beds = new Map();
  function covered(p, width) {
    for (const nest of nests) {
      const dx = p.x - nest.x - .5, dz = p.z - nest.y - .5;
      if (Math.abs(dx) > 2.3 || Math.abs(dz) > 2.3) continue;
      if (!beds.has(nest)) beds.set(nest, nestFootprint(world, nest, world.abandonedNests.includes(nest)));
      const { leaves, twigs, radius, spread, depth, shelves } = beds.get(nest);
      if ((leaves || twigs) && (dx / (radius * spread + width)) ** 2 + (dz / (radius * depth + width)) ** 2 < 1) return true;
      for (const { foot, radius } of shelves) {
        if ((p.x - foot.x) ** 2 + (p.z - foot.z) ** 2 < (radius + width) ** 2) return true;
      }
    }
    return false;
  }
  for (const patch of world.landscape.patches) {
    const x = patch.index % world.width + .5;
    const z = Math.floor(patch.index / world.width) + .5;
    if (!near(x, z) || nearHearth(world.campfire, x, z)) continue;
    // 株の順番や生えた日によらず、元のマス内で位置と姿を固定する。
    const variation = field => fraction(seed, patch.index, field);
    const yaw = variation(0) * tau;
    const scale = .68 + .42 * variation(4);
    if (patch.kind === 'grass') {
      const p = point(x + (variation(2) - .5) * .32, 0, z + (variation(1) - .5) * .32);
      if (covered(p, .28 * scale)) continue;
      const length = .21 * scale;
      for (let k = 0; k < 7; k++) {
        const angle = yaw + k * 2.4;
        const rise = .75 + .42 * variation(5 + k);
        const out = length * Math.cos(rise), up = length * Math.sin(rise);
        parts.oval(radial(p, angle, .86 * out, .86 * up), k % 2 ? 0x357666 : 0x5fa65a,
          .067 * scale, .022 * scale, length, angle, rise);
        if (k === 1 && patch.water > .04) {
          const drop = radial(p, angle, 1.69 * out, 1.69 * up + .04 * scale);
          parts.oval(drop, 0xa0e6f5, .047 * scale, .055 * scale, .047 * scale);
        }
      }
    } else {
      const p = point(x + (variation(2) - .5) * .44, -.035, z + (variation(1) - .5) * .44);
      const cap = radial(p, yaw, .045 * scale, .035 + (.15 + .07 * variation(3)) * scale);
      const radius = .203 * scale, height = (.12 + .07 * variation(6)) * scale;
      if (covered(cap, radius)) continue;
      parts.twig(p, cap, 0xffdfa0, .069 * scale);
      parts.cap(cap, radius, height, [0xffeee0, 0xffccca, 0xe6cbe5][Math.floor(3 * variation(5))]);
      // 斑点は傘の楕円面に沿わせ、傘の大きさが変わっても浮かせない。
      for (let k = 0; k < 4; k++) {
        const angle = yaw + k * 2.4;
        const r = .22 + k * .19;
        const spot = radial(cap, angle, r * radius, Math.sqrt(1 - r * r) * height);
        const size = (.023 + .018 * variation(7 + k)) * scale;
        parts.oval(spot, 0xffebcf, size, .012 * scale, size, angle, -Math.asin(r));
      }
    }
  }
  for (const { x, y } of world.landscape.buried) {
    if (!near(x + .5, y + .5)) continue;
    parts.oval(point(x + .5, .024, y + .5), 0xab7a4e, .27, .116, .219);
  }
}

export function createGroundDetails(scene, clock, grain) {
  const p = parts(scene, clock, grain);
  const stems = [];
  let previous, tick, left, top, far, watching, lastWet;
  function update(frame) {
    const { world, center, camera } = frame;
    const cx = Math.floor(center.x), cz = Math.floor(center.z);
    const map = camera.isOrthographicCamera;
    // 露の粒数は段階的に変え、雨の補間中も地表の小物を毎フレーム組み直さない。
    const wet = Math.round((frame.wet ?? Number(world.weather === 'rain')) * 12) / 12;
    const guest = !map && frame.watchedGuest;
    const covers = guest && guestSight(camera, guest);
    // 紹介中に視点だけが動いたら、遮る穂が変わったときだけ地表の小物を組み直す。
    if (world === previous && tick === world.tick && left === cx && top === cz && map === far && wet === lastWet
      && watching === !!guest && !stems.some(s => covers(s.root, s.head) !== s.hidden)) return;
    watching = !!guest;
    lastWet = wet;
    stems.length = 0;
    function hideStem(root, head) {
      const hidden = covers(root, head);
      stems.push({ root, head, hidden });
      return hidden;
    }
    previous = world;
    left = cx;
    top = cz;
    tick = world.tick;
    far = map;
    const seed = hashString(world.config.seed);
    const { foliage } = seasonInfo(world);
    const light = daylight(world);
    const reserved = cloverExclusions(world);
    const nests = [...world.nests, ...world.abandonedNests];
    const frost = world.seasons.snow;
    const dew = (.27 + .21 * wet) * (1 - frost);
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
      const close = !map && (x - cx) ** 2 + (z - cz) ** 2 < 12 ** 2;
      if (close && cell.wear > .14 && cell.puddle < .18 && frost < .24) {
        for (let n = 0; n < 7; n++) {
          const gravel = point(x + fraction(h, n, 1) - .5, 0, z + fraction(h, n, 2) - .5);
          const size = .009 + fraction(h, n, 3) ** 2 * .036;
          p.oval(gravel, n % 2 ? 0x865c3d : 0xb8a685, size, size * .52, size * 1.36, h + n);
        }
      }
      // 石の周りは足跡と小石だけ残す。消火後は同じマスの記録から描き直す。
      if (nearHearth(world.campfire, x, z)) continue;
      fallenMaterials(p, cell, x, z, h);
      // 葉の茂った草地だけに三つ葉状の下草を群生させる。
      // 花の有無と金銀の穂の世代はそれぞれの記録からのみ描く。
      if (close && !reserved.has(i) && !cell.plume && cell.wear < .1 && cell.puddle < .16
        && cell.shallow < .06 && frost < .28 && cell.grass > .28
        && fraction(h, 3, 11) < .44 * cell.grass * foliage
        && nests.every(n => (n.x + .5 - x) ** 2 + (n.y + .5 - z) ** 2 > 2.1)) {
        const origin = point(x + fraction(h, 5, 12) * .32 - .16, 0, z + fraction(h, 6, 12) * .32 - .16);
        for (let j = 0; j < 7; j++) {
          const root = radial(origin, j * 2.4 + h, Math.sqrt(j) * .164, 0);
          const size = (.15 + .114 * fraction(h, j, 7)) * foliage;
          const tint = [0x70923e, 0x467535, 0x5d8c43, 0x8cae4c][hash(i, j, h) % 4];
          triplet(p, root, hash(i, j + 1, h), size, tint, dew * cell.moisture * 1.68);
        }
      }
      const plant = !reserved.has(i) && pathClover(cell, h);
      if (plant || visiblePlume(cell, i, reserved)) {
        const root = point(x + fraction(h, 1, 7) * .6 - .3, 0, z + fraction(h, 1, 8) * .6 - .3);
        if (plant) clover(p, root, h, plant);
        else plume(p, root, h, cell.plume, map, guest && hideStem);
      }
    }
    undergrowth(p, world, near, seed, nests);
    p.finish();
  }
  return { update, dispose: p.dispose };
}
