import * as THREE from '../../vendor/three.module.js';
import { hash } from '../hash.js';
import { barkMap, birchMap, blade, peelMap, veinMap } from './plant-surfaces.js';
import { leafSprays } from './leaf-sprays.js';

export const tau = 2 * Math.PI;
export const point = (x, y, z) => new THREE.Vector3(x, y, z);
export const offset = (p, dx, dy, dz) => point(p.x + dx, p.y + dy, p.z + dz);
export const radial = (p, angle, length, rise) =>
  offset(p, Math.sin(angle) * length, rise, Math.cos(angle) * length);
export const fraction = (seed, index, field) => hash(index, field, seed) / 4294967296;

// 苗の寸法を保ち、育つほど幹を伸ばす。枝の横幅や実の半径には加えない。
export const treeScale = tree => (.19 + .81 * tree.growth) * (1 + (tree.giant ?? 0));
export const trunkLift = tree => .7 * tree.growth * treeScale(tree);

// 幹のうねりと小枝を挿す座標に同じ中心線を使う。両端は保存済みの節に一致する。
function axis(t) {
  return point(Math.sin(t * Math.PI) * .66 + Math.sin(t * tau) * .28,
    t - .5, .23 * Math.sin(t * Math.PI * 3));
}

function bough(root = false, branch = false, leader = false) {
  const geometry = root ? new THREE.CylinderGeometry(.12, 1, 1, 8, 5)
    : new THREE.CylinderGeometry(leader ? .035 : branch ? .35 : .68, 1, 1, branch ? 10 : 18, branch ? 8 : 15);
  const { position } = geometry.attributes;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), t = position.getY(i) + .5;
    const p = axis(t);
    const theta = Math.atan2(x, z);
    const ridge = .11 * Math.sin(5 * theta + 2 * t) + .06 * Math.sin(t * 13 + theta);
    // 枝の付け根には丸みを残し、幹の裾は根に向かってゆるく広げる。
    const flare = branch ? .06 : root ? .05 : .46;
    const radius = (1 + flare * (1 - t) ** 5 + ridge) * (1 - (branch ? .26 : .69) * t ** 21);
    const moss = branch ? 0 : root ? t : Math.max(0, .5 - t) * 1.8;
    const value = .95 + ridge * 1.4 + .13 * Math.sin(t * 31 + theta * 11);
    colors.push(value * (1 - moss * .58), value, value * (1 - moss * .2));
    position.setXYZ(i, (root ? .24 : 1) * p.x + x * radius, p.y, p.z + z * radius);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function berry() {
  const geometry = new THREE.SphereGeometry(1, 23, 18);
  const { position } = geometry.attributes;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const lobe = Math.cos(5 * Math.atan2(x, z)) * .026;
    const width = 1 + .07 * y + lobe;
    position.setXYZ(i, x * width, y * (1 - .17 * y ** 20), z * width);
    const light = .88 + .47 * y;
    colors.push(light, light * (1.5 - y), light * (1.24 - y));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// 手元と寝床の台で同じ丸みと石目を使う。底は平らに、上は片側に傾ける。
export function pebble() {
  const geometry = new THREE.SphereGeometry(1, 28, 24);
  const { position } = geometry.attributes;
  const colors = [];
  const shade = new THREE.Color(0x387193), sky = new THREE.Color(0x99eeed);
  const quartz = new THREE.Color(0xe6ffff), tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const width = 1 - .21 * y + .06 * z;
    position.setXYZ(i, x * width + .12 * y, Math.max(-.78, y - .13 * x), z * width);
    const vein = y - .31 * x + .09 * Math.sin(x * 5 + z * 3);
    tint.copy(shade).lerp(sky, THREE.MathUtils.smoothstep(y, -.35, .84));
    tint.lerp(quartz, .49 * Math.exp(-120 * (vein - .25) ** 2));
    colors.push(tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// 火床の石は角を少し残し、土に埋まった底と傾いた上面を作る。
function hearthStone() {
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const { position } = geometry.attributes;
  const smooth = geometry.attributes.normal.clone();
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const ridge = .075 * Math.sin(4 * x + 3 * z) + .036 * Math.cos(7 * y - 5 * z);
    const width = 1 + ridge - .13 * y;
    position.setXYZ(i, x * width, Math.max(-.67, y * (1.3 - .42 * y * y) + .18 * x + ridge), z * width);
    const shade = .84 + .26 * y + ridge;
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal;
  for (let i = 0; i < normal.array.length; i++) {
    normal.array[i] = normal.array[i] * .38 + smooth.array[i] * .62;
  }
  geometry.normalizeNormals();
  return geometry;
}

function contactShadow() {
  const n = 64, rgba = new Uint8Array(n * n * 4).fill(255);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot(i % n - 31.5, Math.floor(i / n) - 31.5) / 32;
    rgba[4 * i + 3] = Math.round(172 * (1 - THREE.MathUtils.smoothstep(r, .23, 1)));
  }
  const texture = new THREE.DataTexture(rgba, n, n);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// 全株の同じ部位を一度に描く。容量が足りなくなった時だけ行列バッファを拡張する。
export function batch(scene, geometry, material, capacity, shadow = true) {
  function allocate(count) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  let mesh = allocate(capacity);
  const matrix = new THREE.Matrix4(), tint = new THREE.Color();
  return {
    add(origin, rotation, size, color, intensity = 1) {
      if (mesh.count === mesh.instanceMatrix.count) {
        const old = mesh;
        const index = scene.children.indexOf(old);
        mesh = allocate(old.count * 2);
        mesh.instanceMatrix.array.set(old.instanceMatrix.array);
        mesh.instanceColor.array.set(old.instanceColor.array);
        mesh.count = old.count;
        scene.remove(old);
        // 全景で容量が増えても、末尾に追加した部位を元の描画順に戻す。
        scene.children.splice(index, 0, scene.children.pop());
        old.dispose();
      }
      mesh.setMatrixAt(mesh.count, matrix.compose(origin, rotation, size));
      mesh.setColorAt(mesh.count++, tint.set(color).multiplyScalar(intensity));
    },
    clear() { mesh.count = 0; },
    markWhole() {
      if (material.userData.wholeCount) material.userData.wholeCount.value = mesh.count;
    },
    finish(castShadow = shadow) {
      mesh.castShadow = castShadow;
      mesh.visible = mesh.count > 0;
      mesh.boundingSphere = null;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      scene.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

// レンズ直前の樹木は株単位で除外済み。残った枝が顔を横切る部分だけ小さく抜く。
function openView(material, mask, sheen = '') {
  const wholeCount = material.userData.wholeCount = { value: 0 };
  material.customProgramCacheKey = () => sheen;
  material.onBeforeCompile = shader => {
    shader.uniforms.watchPoint = mask;
    shader.uniforms.wholeCount = wholeCount;
    // 先頭の小花と灯りは全体で判定済み。花弁やひもの一部だけを切らない。
    shader.vertexShader = 'uniform int wholeCount; flat out int wholeObject;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n wholeObject = int(gl_InstanceID < wholeCount);');
    shader.fragmentShader = 'uniform vec4 watchPoint; flat in int wholeObject;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
       float heightAboveGround = cameraPosition.y - dot(vViewPosition, viewMatrix[1].xyz);
       if (wholeObject == 0 && watchPoint.w > 0. && heightAboveGround > .42 && vViewPosition.z < watchPoint.z - .52 * watchPoint.w) {
         float depth = vViewPosition.z / max(.01,watchPoint.z);
         vec2 delta = vViewPosition.xy * watchPoint.z / max(.001,vViewPosition.z) - watchPoint.xy;
         if (length(delta) < .84 * watchPoint.w + (1.-depth) * .84) discard;
       }`).replace('#include <opaque_fragment>', sheen + '\n#include <opaque_fragment>');
  };
  return material;
}

export function createPlantParts(scene) {
  const vein = veinMap(false), petal = veinMap(true), bark = barkMap(), peel = peelMap(), shade = contactShadow();
  const birch = birchMap();
  const mask = { value: new THREE.Vector4() };
  const lit = (options, sheen) => openView(new THREE.MeshStandardMaterial(options), mask, sheen);
  const wood = { map: bark, bumpMap: bark, bumpScale: .052, roughness: .86 };
  // 背面からの光を葉脈や花弁に通し、見る角度に応じて果皮と雫に空の照り返しを映す。
  const transmit = `
    float rim = pow(1. - abs(dot(normal,normalize(vViewPosition))),2.);
    outgoingLight += diffuseColor.rgb * (reflectedLight.indirectDiffuse + .05) * (.27 + rim * 1.1);
    #if NUM_DIR_LIGHTS > 0
      float back = max(0.,-dot(normal,directionalLights[0].direction));
      outgoingLight += diffuseColor.rgb * directionalLights[0].color * back * .09;
    #endif`;
  const reflection = `
    vec3 direction = reflect(-normalize(vViewPosition),normal);
    float fresnel = pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
    float glint = pow(max(0.,dot(direction, normalize(vec3(-.52, .78, .34)))),28.);
    vec3 lightLevel = vec3(.04);
    #if NUM_DIR_LIGHTS > 0
      lightLevel += directionalLights[0].color;
    #endif
    vec3 sky = (vec3(.74,.86,1.) * smoothstep(.16,.65,direction.y) * (.022 + .19*fresnel)
      + vec3(.95,1.,1.) * glint * .23) * lightLevel;`;
  const leaves = { side: THREE.DoubleSide, map: vein, bumpMap: vein, bumpScale: .005,
    vertexColors: true, roughness: .54 };
  const petals = () => lit({ ...leaves, map: petal, bumpMap: petal, bumpScale: .0017 },
    transmit + '\noutgoingLight += rim * .12 * reflectedLight.indirectDiffuse;');
  const parts = {
    bough: batch(scene, bough(), lit({ ...wood, vertexColors: true }), 64),
    arm: batch(scene, bough(false, true), lit({ ...wood, vertexColors: true }), 128),
    whiteBark: batch(scene, bough(), lit({ ...wood, map: birch, bumpMap: birch, vertexColors: true }), 32),
    leader: batch(scene, bough(false, false, true), lit({ ...wood, vertexColors: true }), 16),
    root: batch(scene, bough(true), lit({ ...wood, vertexColors: true }), 96),
    shade: batch(scene, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }), 64, false),
    trunk: batch(scene, new THREE.CylinderGeometry(.77, 1, 1, 10), lit(wood), 256),
    stick: batch(scene, new THREE.CylinderGeometry(.95, 1, 1, 6), lit({ map: bark }), 2048),
    plank: batch(scene, new THREE.BoxGeometry(), lit(wood), 32),
    leaf: batch(scene, blade(false), lit(leaves, transmit), 4096),
    broad: batch(scene, blade(false, true), lit(leaves, transmit), 256),
    petal: batch(scene, blade(true), petals(), 512, false),
    bud: batch(scene, blade(true, false, true), petals(), 256, false),
    berry: batch(scene, berry(), lit({ map: peel, bumpMap: peel, bumpScale: .0009, roughness: .32,
      vertexColors: true }, reflection + 'outgoingLight += sky;'), 128),
    stone: batch(scene, pebble(), lit({ vertexColors: true, roughness: .24 }, reflection + 'outgoingLight += sky;'), 16),
    hearthStone: batch(scene, hearthStone(), lit({ vertexColors: true, map: bark, roughness: .95 }), 48),
    dew: batch(scene, new THREE.SphereGeometry(1, 9, 6), lit({ roughness: .14, transparent: true,
      opacity: .73, depthWrite: false }, reflection + `
        outgoingLight = sky * 2. + outgoingLight * (.24 + fresnel);
        outgoingLight += lightLevel * (.1 * fresnel + .55 * pow(max(0., -normal.y), 8.));
      `), 256, false),
    bead: batch(scene, new THREE.SphereGeometry(1, 7, 5), lit({ roughness: .62 }), 256, false),
    lantern: batch(scene, new THREE.SphereGeometry(1, 9, 7), new THREE.MeshBasicMaterial(), 16, false),
  };
  const sprays = distant => Object.fromEntries(leafSprays(distant).map(([kind, geometry]) =>
    [kind, batch(scene, geometry, lit(leaves, transmit), 512)]));
  const near = sprays(false), far = sprays(true);
  const batches = [...Object.values(parts), ...Object.values(near), ...Object.values(far)];
  const rotation = new THREE.Quaternion(), angles = new THREE.Euler(), scale = point(), middle = point();
  const identity = new THREE.Quaternion(), up = point(0, 1, 0), direction = point();
  const orient = (yaw, rise, roll) => rotation.setFromEuler(angles.set(-rise, yaw, roll, 'YXZ'));
  return {
    clear() { for (const b of batches) b.clear(); },
    markWhole() { for (const b of batches) b.markWhole(); },
    finish() { for (const b of batches) b.finish(); },
    dispose() {
      for (const b of batches) b.dispose();
      bark.dispose();
      birch.dispose();
      vein.dispose();
      petal.dispose();
      peel.dispose();
      shade.dispose();
    },
    reveal(camera, resident, center) {
      if (camera.isOrthographicCamera || !resident ||
        Math.hypot(resident.x - center.x, resident.z - center.z) >= 2.1) {
        mask.value.w = 0;
        return;
      }
      const { x, z, size } = resident;
      middle.set(x, size * .53, z).applyMatrix4(camera.matrixWorldInverse).negate();
      mask.value.set(middle.x, middle.y, middle.z, size * .63);
    },
    coversSubject(camera, tip, fruit, radius = 0) {
      const face = mask.value;
      if (!face.w) return false;
      tip.applyMatrix4(camera.matrixWorldInverse).negate();
      // 芯が体の内側に入ると、立ち止まってからも外側の花弁だけが突き出す。
      if (tip.distanceToSquared(face) < (.76 * face.w) ** 2) return true;
      if (fruit && tip.z > 0 && tip.z < fruit.z) {
        const depth = tip.z / fruit.z;
        // 地面の実は、花の芯だけでなく株元の葉や脇花も遮る。
        if (Math.hypot(tip.x - fruit.x * depth, tip.y - fruit.y * depth) < .29 + .16 * depth) return true;
      }
      if (tip.z <= 0 || tip.z >= face.z - .52 * face.w) return false;
      const depth = tip.z / face.z;
      return Math.hypot(tip.x - face.x * depth, tip.y - face.y * depth) < radius + .62 * face.w * depth;
    },
    shade(origin, rx, rz = rx) {
      parts.shade.add(offset(origin, 0, .012, 0), identity, scale.set(rx, 1, rz), '#251808');
    },
    root(start, end, radius, color) {
      const length = direction.subVectors(end, start).length();
      middle.lerpVectors(start, end, .5);
      parts.root.add(middle, rotation.setFromUnitVectors(up, direction.normalize()),
        scale.set(radius, length, radius), color);
    },
    bough(start, end, radius, twist, color, part = 'bough') {
      const length = direction.subVectors(end, start).length();
      const q = new THREE.Quaternion().setFromUnitVectors(up, direction.normalize());
      q.multiply(rotation.setFromAxisAngle(up, twist));
      const size = point(radius, length, radius);
      const center = start.clone().lerp(end, .5);
      parts[part].add(center, q, size, color);
      return t => axis(t).multiply(size).applyQuaternion(q).add(center);
    },
    rod(start, end, radius, color) {
      const length = direction.subVectors(end, start).length();
      if (length < .001 || radius <= 0) return;
      const part = radius > .065 ? parts.trunk : parts.stick;
      middle.lerpVectors(start, end, .5);
      part.add(middle, rotation.setFromUnitVectors(up, direction.normalize()),
        scale.set(radius, length + .4 * radius, radius), color);
    },
    plank(position, width, height, depth, color, yaw = 0) {
      parts.plank.add(position, orient(yaw, 0, 0), scale.set(width, height, depth), color);
    },
    oval(position, color, rx, ry = rx, rz = rx, name = 'bead', yaw = 0) {
      parts[name].add(position, yaw ? orient(yaw, 0, 0) : identity, scale.set(rx, ry, rz), color);
    },
    shoot(kind, position, angle, rise, roll, length, width, color, shade, dew, distant) {
      const shoots = distant ? far : near;
      shoots[kind].add(position, orient(angle, rise, roll), scale.set(width * length, length, length), color, shade);
      if (dew) {
        const tip = point(0, -.08 * length, length).applyQuaternion(rotation).add(position);
        parts.dew.add(offset(tip, 0, -dew * .69, 0), identity, scale.set(dew, dew * 1.28, dew), '#a3ccd1');
      }
    },
    leaf(position, angle, rise, length, width, color, roll = 0, shade = 1, fold = 1, dew = 0) {
      const blade = length > .91 || dew ? parts.broad : parts.leaf;
      blade.add(position, orient(angle, rise, roll), scale.set(width, length * fold, length), color, shade);
      if (dew) {
        const tip = point(0, -.193 * length * fold, length).applyQuaternion(rotation).add(position);
        parts.dew.add(offset(tip, 0, -dew * .69, 0), identity, scale.set(dew, dew * 1.28, dew), '#a3ccd1');
      }
    },
    bloom(position, color, radius, count = 5, spread = 1, tilt = 0, pollen = '#ffb730', dew = false) {
      const layers = count > 7 ? 2 : 1;
      const cup = .04 + 1.14 * (1 - spread);
      const pitch = new THREE.Quaternion().setFromAxisAngle(point(1, 0, 0), tilt);
      const azimuth = Math.cos(position.x * 10 + position.z * 7) * .77;
      if (spread < .18) {
        for (let i = 0; i < 5; i++) {
          const a = azimuth + tau * i / 5;
          orient(a, 0, 0).premultiply(pitch);
          parts.bud.add(position, rotation, scale.set(radius, radius * (1 + .035 * Math.sin(i)), radius), color);
          orient(a, .91, 0).premultiply(pitch);
          parts.leaf.add(position, rotation, scale.set(radius * .6, radius * .27, radius * .73), '#668733');
        }
        if (dew) {
          const p = point(.4, .55, .31).multiplyScalar(radius).applyQuaternion(pitch).add(position);
          parts.dew.add(p, identity, scale.setScalar(radius * .131), '#d8eaff');
        }
        return;
      }
      for (let i = 0; i < count; i++) {
        const a = i * tau * layers / count + (i >= count / layers ? .65 : 0) + azimuth;
        const inner = layers === 2 && i >= count / layers;
        const length = radius * (inner ? .76 : 1) * (1 + .046 * Math.sin(a * 7));
        const width = length * (count === 6 ? .37 : .59) * (.52 + .48 * spread);
        orient(a, cup + (inner ? .32 : 0) + .084 * Math.sin(3 * a), .16 * Math.cos(a)).premultiply(pitch);
        parts.petal.add(position, rotation, scale.set(width, length, length), color);
        if (dew && !inner && (i === 0 || i === 3)) {
          const p = point(0, .171 * length, .961 * length).applyQuaternion(rotation).add(position);
          const r = radius * (i ? .051 : .083);
          parts.dew.add(p, identity, scale.set(r, 1.08 * r, r), '#edcedf');
        }
      }
      const r = radius * .195;
      parts.bead.add(offset(position, 0, .32 * r, .5 * tilt * r), identity, scale.set(r, .84 * r, r), pollen);
      if (radius > .15 && spread > .22) for (let i = 0; i < 8; i++) {
        const a = i * tau / 8;
        const p = radial(point(), a, radius * .24, radius * (.28 + .11 * Math.sin(i * 3.42)));
        p.applyQuaternion(pitch).add(position);
        this.rod(position, p, radius * .022, '#ffd980');
        this.oval(p, pollen, radius * .056, radius * .072, radius * .048);
      }
    },
  };
}
