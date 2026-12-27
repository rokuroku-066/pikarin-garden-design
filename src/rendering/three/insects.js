import * as THREE from '../../vendor/three.module.js';
import { MAX_BUTTERFLIES } from '../../simulation/pollinators.js';
import { fireflyVisibility } from '../fireflies.js';

// 前翅は先端を前に伸ばし、後翅は丸く広げる。u は外周に沿った位置、v は付け根からの割合。
function wing(hind) {
  const edge = hind
    ? [[.02, .01], [.16, -.015], [.24, .035], [.235, .126], [.17, .198], [.08, .217], [.015, .116]]
    : [[.025, -.084], [.14, -.158], [.26, -.21], [.335, -.197], [.336, -.096], [.29, -.016], [.19, .037], [.02, .034]];
  const contour = new THREE.CatmullRomCurve3(edge.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const geometry = new THREE.PlaneGeometry(1, 1, 60, 5);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const root = (hind ? .015 : -.058) + u * .054;
    const p = contour.getPointAt(u);
    const scallop = .045 * v ** 3 * THREE.MathUtils.smoothstep(u, .28, .55) * Math.cos(12 * Math.PI * u);
    position.setXYZ(i, p.x * v * (1 - scallop), 0, THREE.MathUtils.lerp(root, p.z, v * (1 - scallop)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

// 羽脈とクリーム色の斑点を同じ面の表裏に描き、羽を閉じても縁から離さない。
function wingMaterial() {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .76 });
  material.defines.USE_UV = '';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 ink = vec3(.078, .032, .075);
      vec3 cream = vec3(1., .91, .62);
      float u = vUv.x, v = vUv.y;
      float rib = fract(u * 6.) - .5;
      float vein = smoothstep(.45, .5, abs(rib)) * smoothstep(.14, .86, v);
      float edge = min(min(u, 1.-u) * 1.7 - .054, .83 - v - .07 * rib * rib);
      float aa = max(.006, min(.08, fwidth(edge) * .6));
      vec3 dye = mix(diffuseColor.rgb, cream, .28 * (1.-v)) * (1.-.45 * vein);
      diffuseColor.rgb = mix(ink, dye, smoothstep(-aa, aa, edge));
      float spot = length(vec2(rib * .36, v-.906));
      diffuseColor.rgb = mix(diffuseColor.rgb, cream, 1.-smoothstep(.052-aa, .052+aa, spot));
    `);
  };
  return material;
}

export function createInsects(scene) {
  const material = wingMaterial();
  const wings = [false, true].map(hind => {
    const mesh = new THREE.InstancedMesh(wing(hind), material, 2 * MAX_BUTTERFLIES);
    mesh.name = hind ? 'hindwings' : 'forewings';
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  const basis = new THREE.Matrix4(), matrix = new THREE.Matrix4(), tint = new THREE.Color();

  function butterfly(model, p, id, a, color, hind) {
    // 少し頭を下げ、低い視点でも開いた羽が見えるようにする。向きは個体ごとに固定。
    basis.makeRotationY(Math.PI + (id % 2 ? .52 : -.52)).multiply(matrix.makeRotationX(-.24));
    basis.setPosition(p.x, p.y + .06, p.z);
    const piece = model(basis);
    piece(0x342628, 0, 0, 0, .029, .032, .145);
    piece(0x472735, 0, .009, -.119, .047, .044, .041);
    for (const s of [-1, 1]) {
      piece(0x231729, s * .033, .015, -.141, .018, .021, .016);
      piece(0x462631, s * .039, .062, -.174, .006, .069, .006, -s * .43, -.77);
      piece(0xffc360, s * .065, .104, -.214, .013, .015, .014);
      for (const [i, mesh] of wings.entries()) {
        // 縮尺を反転せず、胴の左右から同じ角度だけ持ち上げる。後翅は少し下に重ねる。
        const angle = i ? a * .92 : a;
        matrix.makeRotationZ(s > 0 ? angle : Math.PI - angle).setPosition(s * .014, i ? 0 : .01, 0);
        mesh.setColorAt(mesh.count, tint.set(i === 1 && hind ? hind : color));
        mesh.setMatrixAt(mesh.count++, matrix.premultiply(basis));
      }
    }
  }

  function midge(part, x, y, z, a) {
    part(0xe49925, x, y, z, .038, .034, .052);
    part(0x4c2c26, x, y + .006, z - .046, .03, .029, .026);
    const angle = .55 + .41 * Math.sin(a * 8);
    for (const s of [-1, 1]) {
      part(0xfffcee, x + s * .043 * Math.cos(angle), y + .021 + .043 * Math.sin(angle),
        z, .051, .009, .023, s * angle);
    }
  }

  function fireflies(part, { world, time }) {
    for (const f of world.fireflies) {
      const size = Math.sqrt(fireflyVisibility(f));
      if (!size) continue;
      // 腹端の光は light.js の芯に任せ、消灯に合わせて頭と羽も縮める。
      const x = f.x + .5, z = f.y + .5 - .061 * size, y = .75 + .035 * size;
      part(0xc96333, x, y, z, .03 * size, .028 * size, .046 * size, 0, .53);
      part(0x302239, x, y + .017 * size, z - .041 * size, .027 * size, .025 * size, .025 * size);
      const angle = .54 + .38 * Math.sin(time * 19 + f.id);
      for (const s of [-1, 1]) {
        part(0xc4e5cf, x + s * .059 * size * Math.cos(angle), y + .059 * size * Math.sin(angle),
          z, .066 * size, .011 * size, .027 * size, s * angle);
      }
    }
  }

  function begin() {
    for (const mesh of wings) mesh.count = 0;
  }
  function end() {
    for (const mesh of wings) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
  }
  return { begin, butterfly, midge, fireflies, end };
}
