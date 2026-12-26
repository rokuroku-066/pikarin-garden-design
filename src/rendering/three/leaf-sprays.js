import * as THREE from '../../vendor/three.module.js';

// 小枝の根元が原点、先端が +Z、葉の表が +Y。葉の左右の幅は主脈に沿って変わる。
const types = {
  apple:   { count: 8, length: .45, width: .64, turn: 1.12, outline: [.05, .87, 1, .71, 0] },
  zelkova: { count: 10, length: .36, width: .5, turn: .95, outline: [.08, 1, .78, 0] },
  birch:   { count: 8, length: .36, width: .78, turn: 1.24, outline: [.05, 1, .7, 0] },
  willow:  { count: 10, length: .33, width: .27, turn: .75, outline: [.03, 1, .72, 0] },
  trail:   { count: 16, length: .19, width: .23, turn: .56, outline: [.03, 1, 0] },
  yew:     { count: 16, length: .35, width: .41, turn: 1.1, outline: [.12, 1, 0] },
  oak:     { count: 7, length: .49, width: .59, turn: 1.11, outline: [.05, .65, .41, 1, .61, .96, .68, 0] },
  rowan:   { count: 13, length: .29, width: .43, turn: 1.21, outline: [.08, 1, .77, 0] },
};

export function leafSprays(distant) {
  return Object.entries(types).map(([kind, type]) => [kind, spray(kind, type, distant)]);
}

function spray(kind, { count, length, width, turn, outline }, distant) {
  const positions = [], colors = [], uv = [], indices = [];
  const vertex = (x, y, z, u, v, value) => {
    positions.push(x, y, z);
    colors.push(value * (.89 + .21 * v), value, value * .94);
    uv.push(u, v);
  };
  // 葉軸を上下に弓なりにし、節ごとに交互に葉を出す。先端の葉だけは軸の延長上に置く。
  const arch = t => .067 * Math.sin(Math.PI * t);
  const end = 1 - length * .78;
  const steps = distant ? 3 : 6;
  for (let i = 0; i <= steps; i++) {
    const z = end * i / steps, w = .011 - .007 * i / steps;
    const k = positions.length / 3;
    for (const side of [-1, 1]) vertex(w * side, arch(z), z, .5, 0, .48);
    if (i) indices.push(k - 2, k, k - 1, k, k + 1, k - 1);
  }
  for (let i = 0; i <= count; i++) {
    const tip = i === count;
    const pair = kind === 'rowan' ? Math.floor(i / 2) * 2 : i;
    const start = tip ? end : end * (.11 + .84 * pair / count);
    const side = i % 2 ? -1 : 1;
    const angle = tip ? 0 : side * (turn + .23 * Math.cos(i * 3.71) - .29 * start);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    const size = tip ? 1 - start : length * (.89 + .14 * Math.sin(i * 8.15) + .11 * Math.sin(start * 5));
    const pitch = kind === 'willow' || kind === 'trail' ? .08 : .17 + .33 * Math.cos(i * 5.02);
    const roll = tip ? 0 : .39 * Math.sin(i * 3.87);
    const dy = tip ? -.08 - arch(start) : size * (pitch - .23);
    // 遠くでは両縁と両端の四頂点だけを残し、同じ軸と向きで葉を折る。
    if (distant) {
      const k = positions.length / 3;
      vertex(0, arch(start), start, .5, 0, .58);
      for (const side of [-1, 1]) {
        const dx = side * size * width * .62;
        vertex(sin * size * .45 + cos * dx, arch(start) + dy * .45 + roll * dx + .07 * size,
          start + cos * size * .45 - sin * dx, .5 + .5 * side, .45, .78 + .34 * start);
      }
      vertex(sin * size, arch(start) + dy, start + cos * size, .5, 1, 1.13);
      indices.push(k, k + 1, k + 3, k, k + 3, k + 2);
      continue;
    }
    for (let j = 0; j < outline.length; j++) {
      const t = j / (outline.length - 1);
      const y = arch(start) + dy * t + size * .12 * Math.sin(t * Math.PI);
      const k = positions.length / 3;
      for (const across of [-1, 0, 1]) {
        const dx = across * size * width * .5 * outline[j];
        vertex(sin * size * t + cos * dx, y + roll * dx - .26 * Math.abs(dx),
          start + cos * size * t - sin * dx, .5 + .5 * across, t,
          (.61 + .42 * start + .23 * t) * (across ? .91 : 1.1));
      }
      if (j) {
        for (const m of [k, k + 1]) {
          indices.push(m - 3, m, m - 2);
          if (t < 1) indices.push(m, m + 1, m - 2);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
