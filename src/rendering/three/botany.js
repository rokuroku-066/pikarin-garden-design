import * as THREE from '../../vendor/three.module.js';
import { hash } from '../pixels.js';

export const tau = 2 * Math.PI;
export const point = (x, y, z) => new THREE.Vector3(x, y, z);
export const offset = (p, dx, dy, dz) => point(p.x + dx, p.y + dy, p.z + dz);
export const radial = (p, angle, length, rise) =>
  offset(p, Math.sin(angle) * length, rise, Math.cos(angle) * length);
export const fraction = (seed, index, field) => hash(index, field, seed) / 4294967296;

// 葉柄から先端へ向けて反らせ、中心線で折った葉と、丸い杯状の花弁。
function blade(petal) {
  const positions = [], colors = [], uvs = [], indices = [];
  const rows = 6;
  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    const breadth = Math.sin(v * Math.PI) ** (petal ? .38 : .77) * (petal ? .3 + v : .58 - .18 * v);
    for (let col = 0; col < 5; col++) {
      const u = (col - 2) / 2;
      const bend = petal ? .22 * v * v + .09 * u * u * breadth
        : .108 * Math.sin(v * Math.PI) + .14 * Math.abs(u) * breadth - .13 * v * v;
      positions.push(u * breadth, bend, v);
      const shade = petal ? .61 + .57 * v : .48 + .51 * v + .16 * Math.abs(u);
      colors.push(shade, shade, shade);
      uvs.push(col / 4, v);
      if (row && col) {
        const i = row * 5 + col;
        indices.push(i - 6, i - 1, i, i - 6, i, i - 5);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// 小さな共通の凹凸図。分岐する葉脈と縦に裂けた木肌を、近くでのみ見分けられる粒度で刻む。
function grain(leaf) {
  const size = 128, bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fraction(170, x, y);
      let level;
      if (leaf) {
        const axis = Math.abs(x - 63.5);
        const vein = (y + 132 - .62 * axis - .004 * axis * axis) % 16;
        level = 163 + n * 28 + 11 * Math.sin(x * .3 + y * .2);
        if (axis < 1.8 || vein < 1.7) level += axis < 1.8 ? 97 : 56 * (1 - axis / 64);
      } else {
        const column = Math.floor(x + 1.8 * Math.sin(y * .049 + Math.cos(x * .098) * 4));
        level = 126 + 42 * n + 51 * fraction(112, column, 0)
          + 36 * fraction(984, column >> 2, y >> 4);
        if (fraction(393, column, y >> 5) < .11) level *= .53;
      }
      const i = (y * size + x) * 4;
      bytes[i] = bytes[i + 1] = bytes[i + 2] = Math.min(255, level);
      bytes[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(bytes, size, size);
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// 幹のうねりと小枝を挿す座標に同じ中心線を使う。両端は保存済みの節に一致する。
function axis(t) {
  return point(Math.sin(t * Math.PI) * .68 + Math.sin(t * tau) * .34,
    t - .5, .36 * Math.sin(t * Math.PI * 3));
}

function bough() {
  const geometry = new THREE.CylinderGeometry(.53, 1, 1, 16, 13);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), t = position.getY(i) + .5;
    const p = axis(t);
    const theta = Math.atan2(x, z);
    const radius = 1 + .41 * (1 - t) ** 6 + .07 * Math.sin(5 * theta + 2 * t) + .04 * Math.sin(t * 13 + theta);
    position.setXYZ(i, p.x + x * radius, p.y, p.z + z * radius);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function berry() {
  const geometry = new THREE.SphereGeometry(1, 18, 14);
  const { position } = geometry.attributes;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const lobe = Math.cos(5 * Math.atan2(x, z)) * .026;
    const width = 1 + .115 * y + lobe;
    position.setXYZ(i, x * width, y * (1 - .17 * y ** 20), z * width);
    const highlight = Math.max(0, y * .64 - x * .47 + z * .6) ** 38;
    const light = .79 + .46 * y;
    colors.push(light + highlight, light + highlight * 12, light + highlight * 21);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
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
        mesh = allocate(old.count * 2);
        mesh.instanceMatrix.array.set(old.instanceMatrix.array);
        mesh.instanceColor.array.set(old.instanceColor.array);
        mesh.count = old.count;
        scene.remove(old);
        old.dispose();
      }
      mesh.setMatrixAt(mesh.count, matrix.compose(origin, rotation, size));
      mesh.setColorAt(mesh.count++, tint.set(color).multiplyScalar(intensity));
    },
    clear() { mesh.count = 0; },
    finish() {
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

// レンズ直前の枝は画面全体を覆うため、距離でも間引く。遠い枝は手元を隠す部分だけを透かす。
function openView(material, mask) {
  material.onBeforeCompile = shader => {
    shader.uniforms.watchPoint = mask;
    shader.fragmentShader = 'uniform vec4 watchPoint;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
       float heightAboveGround = cameraPosition.y - dot(vViewPosition, viewMatrix[1].xyz);
       if (watchPoint.w > 0. && heightAboveGround > .23 * watchPoint.w && vViewPosition.z < watchPoint.z - .48 * watchPoint.w) {
         float depth = vViewPosition.z / max(.01,watchPoint.z);
         if (depth < .64 && heightAboveGround > .87) discard;
         vec2 delta = vViewPosition.xy * watchPoint.z / max(.001,vViewPosition.z) - watchPoint.xy;
         float width = .82 * watchPoint.w + (1.-depth) * 1.6;
         float fade = mix(1.,smoothstep(.64,.73,depth),smoothstep(.78,1.,heightAboveGround))
                    * smoothstep(width,width*1.14,length(delta));
         if (fade < fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))))) discard;
       }`);
  };
  return material;
}

export function createPlantParts(scene) {
  const vein = grain(true), bark = grain(false), shade = contactShadow();
  const mask = { value: new THREE.Vector4() };
  const lit = options => openView(new THREE.MeshStandardMaterial(options), mask);
  const wood = { map: bark, bumpMap: bark, bumpScale: .02, roughness: .92 };
  const parts = {
    bough: batch(scene, bough(), lit(wood), 64),
    shade: batch(scene, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }), 64, false),
    trunk: batch(scene, new THREE.CylinderGeometry(.77, 1, 1, 10), lit(wood), 256),
    stick: batch(scene, new THREE.CylinderGeometry(.72, 1, 1, 6), lit({ map: bark }), 1024),
    plank: batch(scene, new THREE.BoxGeometry(), lit(wood), 32),
    leaf: batch(scene, blade(false), lit({ side: THREE.DoubleSide, map: vein,
      bumpMap: vein, bumpScale: .008, vertexColors: true, roughness: .72 }), 4096),
    petal: batch(scene, blade(true), lit({ side: THREE.DoubleSide, vertexColors: true,
      roughness: .65 }), 512, false),
    berry: batch(scene, berry(), lit({ roughness: .29, vertexColors: true }), 128),
    bead: batch(scene, new THREE.SphereGeometry(1, 7, 5), lit({ roughness: .62 }), 256, false),
    lantern: batch(scene, new THREE.SphereGeometry(1, 9, 7), new THREE.MeshBasicMaterial(), 16, false),
  };
  const batches = Object.values(parts);
  const rotation = new THREE.Quaternion(), angles = new THREE.Euler(), scale = point(), middle = point();
  const identity = new THREE.Quaternion(), up = point(0, 1, 0), direction = point();
  const orient = (yaw, rise, roll) => rotation.setFromEuler(angles.set(-rise, yaw, roll, 'YXZ'));
  return {
    clear() { for (const b of batches) b.clear(); },
    finish() { for (const b of batches) b.finish(); },
    dispose() {
      for (const b of batches) b.dispose();
      bark.dispose();
      vein.dispose();
      shade.dispose();
    },
    reveal(camera, resident, center) {
      if (camera.isOrthographicCamera || !resident) { mask.value.w = 0; return; }
      const near = Math.hypot(resident.x - center.x, resident.z - center.z) < 2.1;
      const { x, z, size } = near ? resident : { ...center, size: 1.25 };
      middle.set(x, size * .53, z).applyMatrix4(camera.matrixWorldInverse).negate();
      mask.value.set(middle.x, middle.y, middle.z, size * .63);
    },
    shade(origin, rx, rz = rx) {
      parts.shade.add(offset(origin, 0, .012, 0), identity, scale.set(rx, 1, rz), '#251808');
    },
    bough(start, end, radius, twist, color) {
      const length = direction.subVectors(end, start).length();
      const q = new THREE.Quaternion().setFromUnitVectors(up, direction.normalize());
      q.multiply(rotation.setFromAxisAngle(up, twist));
      const size = point(radius, length, radius);
      const center = start.clone().lerp(end, .5);
      parts.bough.add(center, q, size, color);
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
    oval(position, color, rx, ry = rx, rz = rx, name = 'bead') {
      parts[name].add(position, identity, scale.set(rx, ry, rz), color);
    },
    leaf(position, angle, rise, length, width, color, roll = 0, shade = 1, fold = 1) {
      parts.leaf.add(position, orient(angle, rise, roll), scale.set(width, length * fold, length), color, shade);
    },
    bloom(position, color, radius, count = 5, spread = 1, tilt = 0, pollen = '#ffb730') {
      const layers = count > 7 ? 2 : 1;
      const cup = .03 + 1.18 * (1 - spread);
      for (let i = 0; i < count; i++) {
        const a = i * tau * layers / count + (i >= count / layers ? .65 : 0);
        const inner = layers === 2 && i >= count / layers;
        const length = radius * (inner ? .76 : 1);
        const width = length * (count === 6 ? .42 : .61) * (.55 + .45 * spread);
        parts.petal.add(position, orient(a, cup + (inner ? .32 : 0) - tilt * Math.cos(a), 0),
          scale.set(width, length, length), color);
      }
      const r = radius * .24;
      parts.bead.add(offset(position, 0, .36 * r, .5 * tilt * r), identity, scale.set(r, .84 * r, r), pollen);
    },
  };
}
