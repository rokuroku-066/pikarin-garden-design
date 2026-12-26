import * as THREE from '../../vendor/three.module.js';
import { hash } from '../hash.js';

// 同じ模様を全ての株で使う。木肌や果皮の濃淡は、座標だけで決まる連続した粒の重ね合わせ。
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  const a = hash(i, j) * (1 - u) + hash(i + 1, j) * u;
  const b = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u;
  return ((1 - v) * a + v * b) / 4294967296;
}

function texture(sample, size = 128) {
  const bytes = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const [r, g, b] = sample(x / size, y / size, hash(x, y) / 4294967296);
    bytes[i] = r;
    bytes[i + 1] = g;
    bytes[i + 2] = b;
    bytes[i + 3] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size);
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

export function barkMap() {
  return texture((u, v, grain) => {
    const wave = noise(u * 9, v * 5) + .14 * noise(u * 31, v * 18);
    const x = u * 44 + 3 * wave;
    const split = Math.abs(noise(x, v * 8) - .5);
    const lichen = Math.max(0, noise(u * 22, v * 18) + .3 * grain - .82);
    const value = 68 + 69 * wave + 104 * noise(x * 2.6, v * 32)
      + 72 * grain - 104 * Math.exp(-split * 31);
    return [value + 65 * lichen, value + 170 * lichen, value + 205 * lichen];
  }, 256);
}

// 白樺の皮目。幹の周りに長さの違う水平な裂け目が入る。
export function birchMap() {
  return texture((u, v, grain) => {
    const streak = noise(u * 8, v * 43 + .5 * Math.sin(u * 15));
    const value = 196 + 48 * noise(u * 9, v * 4) + 22 * grain - 187 * rib(Math.max(0, .82 - streak), .17);
    return [value + 9, value + 4, value];
  }, 256);
}

export function peelMap() {
  return texture((u, v, grain) => {
    const stripe = noise(37 * u, 7 * v);
    const fleck = grain > .955 ? 1 : 0;
    const red = 168 + stripe * 69 + 33 * grain;
    return [red, 99 + stripe * 135 + fleck * 115, 122 + grain * 48 + fleck * 66];
  });
}

function rib(distance, width) {
  return Math.max(0, 1 - Math.abs(distance) / width);
}

export function veinMap(petal) {
  return texture((u, v, grain) => {
    const x = Math.abs(u * 2 - 1);
    const fine = noise(u * 42, v * 42);
    const waviness = .11 * noise(u * 21, v * 17);
    const branch = 6 * v - x * (petal ? 3.6 : 1.74) + .58 * x * x + waviness + (u < .5 ? .23 : 0);
    const forks = rib(branch - Math.round(branch), .094);
    const side = petal ? rib(x - .54 * v - .032 * fine, .036) : 0;
    const vein = Math.max(rib(x, .044), (forks * .64 + side * .61) * (1 - .62 * x));
    const value = (petal ? 199 : 153) + 103 * vein + grain * 29 + fine * 34;
    return [value + vein * 68, value, value - 44 * vein];
  });
}

// 花弁は丸い先端と根元を細かく割り、反りと縁の波をつける。遠景の樹冠では面数を抑える。
export function blade(petal, close = false, bud = false) {
  const positions = [], colors = [], uvs = [], indices = [];
  const rows = petal ? 13 : close ? 12 : 8;
  const cols = petal || close ? 8 : 3;
  for (let row = 0; row <= rows; row++) {
    const v = (1 - Math.cos(row * Math.PI / rows)) * .5;
    const arc = Math.sin(v * Math.PI);
    const breadth = arc ** (petal ? .46 : .73) * (petal ? .42 + .79 * v : .58 - .18 * v);
    for (let col = 0; col <= cols; col++) {
      const u = 2 * col / cols - 1;
      const bend = petal ? .153 * v * v + .135 * u * u * breadth + .033 * Math.sin(7 * u + 2) * v
        : .092 * arc + .16 * Math.abs(u) * breadth - .193 * v * v + .051 * u * Math.sin(v * 8);
      const notch = petal ? .042 * Math.exp(-23 * u * u) * v ** 6 : 0;
      if (bud) {
        // つぼみの一片は、ふくらんだ腹から先へ巻き込み、隣の一片に縁を重ねる。
        const shell = arc ** .62 * (.63 - .23 * v);
        const a = .89 * u + v * .76;
        positions.push(shell * Math.sin(a), v * (1.21 + .064 * u),
          shell * Math.cos(a) + .064 * (v + u * arc));
      } else {
        positions.push(u * breadth, bend * (1 - v ** 14) + (petal ? .153 : -.193) * v ** 14, v - notch);
      }
      const shade = petal ? .63 + .52 * v : .58 + .53 * v + .19 * Math.abs(u);
      colors.push(shade * (petal ? 1.1 : 1), shade, shade * (petal ? 1 : .93));
      uvs.push(col / cols, v);
      if (row && col) {
        const i = row * (cols + 1) + col;
        indices.push(i - cols - 2, i - 1, i, i - cols - 2, i, i - cols - 1);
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
