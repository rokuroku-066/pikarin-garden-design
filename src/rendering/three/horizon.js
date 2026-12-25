import * as THREE from '../../vendor/three.module.js';
import { seasonInfo } from '../../simulation/time.js';
import { hash } from '../pixels.js';

// 庭の外縁より遠いところに、葉が重なる林の稜線を三層置く。資源や調査対象は作らない。
function ridge(width, height, row) {
  const segments = 1024;
  const strip = new THREE.PlaneGeometry(1, 1, segments, 7);
  const vertices = strip.attributes.position;
  const colors = [];
  const noise = (i, size) => {
    const k = Math.floor(i / size), t = (i % size) / size;
    const a = hash(k, size, row * 1717), b = hash((k + 1) % (segments / size), size, row * 1717);
    return (a + (b - a) * t * t * (3 - 2 * t)) / 4294967296;
  };
  for (let j = 0; j <= 7; j++) for (let n = 0; n <= segments; n++) {
    const i = n % segments;
    const angle = 2 * Math.PI * i / segments, u = j / 7;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const padding = 3 + row * 5 + 2.4 * noise(i, 32) + 2.7 * noise(i, 128);
    const distance = Math.min((width / 2 + padding) / Math.abs(dx), (height / 2 + padding) / Math.abs(dz));
    const fine = hash(i, j, 39) / 4294967296;
    const crown = noise(i, 8) * .7 + noise(i, 16) * .8 + noise(i, 4) * .35 + fine * .2;
    const high = (.7 + row * 2.1) * (.43 + noise(i, 64) * .93 + crown * .33) + crown * 1.46;
    const radius = distance + (1 - Math.sin(u * Math.PI)) * 1.4 + fine * .31;
    vertices.setXYZ(n + j * (segments + 1), width / 2 + radius * dx, high * (1 - u) - .4, height / 2 + radius * dz);
    const value = (.48 + crown * .22 + fine * .26) * (1.14 - .55 * u);
    colors.push(value * (1.14 - u * .5), value, value * (1 + u * .12));
  }
  strip.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return strip;
}

// 地図の外にある林の手前に、低い茂みと光が抜ける樹冠を重ねる。
// 山際が一直線に切れないよう、起伏や木の高さを周囲の株と共有する。
function woodland(scene, width, height) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const colors = [];
  const vertices = geometry.attributes.position;
  const noise = (i, n) => hash(i, n, 716) / 4294967296;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    const knot = noise(Math.round(x * 14 + z * 71), Math.round(y * 64));
    const radius = .87 + knot * .27;
    vertices.setXYZ(i, x * radius, y * radius, z * radius);
    const v = (.33 + .44 * knot) * (.88 + .68 * y);
    colors.push(v * (.94 + y * .16), v, v * (1.12 - y * .25));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const cutoff = { value: 1 };
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.cutoff = cutoff;
    shader.vertexShader = 'varying vec3 crown;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n crown = vec3((instanceMatrix * vec4(position,1.)).xz, -mvPosition.z);');
    shader.fragmentShader = 'varying vec3 crown; uniform float cutoff;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
      if (crown.z < cutoff) discard;
      vec2 p = crown.xy * 12.;
      float breaks = sin(p.x) * sin(p.y) * cos(p.x*.68+p.y*.81);
      outgoingLight *= .84 + .48*breaks + 3.6*smoothstep(.68,.94,breaks);
      #include <opaque_fragment>`);
  };
  const trees = new THREE.InstancedMesh(geometry, material, 1536);
  const transform = new THREE.Object3D(), color = new THREE.Color();
  for (let i = 0; i < trees.count; i++) {
    const layer = i % 3;
    const angle = 2 * Math.PI * (i / trees.count + noise(i, 2) * .006);
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const rise = 1.3 + Math.sin(13 * angle) * .31 + Math.cos(27 * angle) * .34;
    const gap = layer * 3.2 + noise(i, 3) * 2.6 + 1.65;
    const r = Math.min((width / 2 + gap) / Math.abs(dx), (height / 2 + gap) / Math.abs(dz));
    const h = (.27 + layer * 1.55) * (rise + (noise(i, 4) - .5) * .68);
    const diameter = (.61 + layer * .66) * (.72 + noise(i, 8) * .72);
    transform.position.set(width / 2 + dx * r, h - .2, height / 2 + dz * r);
    transform.scale.set(diameter, diameter * (.79 + noise(i, 6) * .6), diameter);
    transform.rotation.y = angle;
    transform.updateMatrix();
    trees.setMatrixAt(i, transform.matrix);
    trees.setColorAt(i, color.setScalar(.37 + noise(i, 12) * 1.01 + layer * .09));
  }
  scene.add(trees);
  return (camera, distance, tone) => {
    trees.visible = !camera.isOrthographicCamera;
    cutoff.value = (distance ?? 0) + .7;
    material.color.copy(tone);
  };
}

export function createHorizon(scene) {
  const tones = [0x48652f, 0x244d35, 0x88502b, 0x687277];
  const tint = new THREE.Color();
  const layers = [];
  let forest;
  return ({ world, day, camera, distance }) => {
    forest ??= woodland(scene, world.width, world.height);
    if (!layers.length) for (let i = 0; i < 3; i++) {
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false,
        transparent: true, depthWrite: false });
      const clip = { value: 0 };
      material.onBeforeCompile = shader => {
        shader.uniforms.cutoff = clip;
        shader.vertexShader = 'varying vec2 ridge;\n' + shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n ridge = vec2(-mvPosition.z,position.y);');
        shader.fragmentShader = 'varying vec2 ridge; uniform float cutoff;\n' + shader.fragmentShader.replace(
          '#include <opaque_fragment>', `diffuseColor.a *= smoothstep(cutoff,cutoff+3.,ridge.x)
            * smoothstep(-.08,1.55,ridge.y);
          #include <opaque_fragment>`);
      };
      const mesh = new THREE.Mesh(ridge(world.width, world.height, i), material);
      mesh.renderOrder = -4 - i;
      scene.add(mesh);
      layers.push({ mesh, clip });
    }
    const season = seasonInfo(world);
    forest(camera, distance, tint.set(0x0c324f).lerp(new THREE.Color(tones[season.index]), day)
      .lerp(scene.background, .045 + .46 * world.seasons.snow));
    for (const [i, { mesh, clip }] of layers.entries()) {
      mesh.visible = !camera.isOrthographicCamera;
      clip.value = (distance ?? 0) + 1;
      mesh.material.color.set(0x071a29).lerp(tint.set(tones[season.index]), day)
        .lerp(scene.background, .18 + .114 * i + .10 * world.seasons.snow);
    }
  };
}
