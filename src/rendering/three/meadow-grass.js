import * as THREE from '../../vendor/three.module.js';
import { hash } from '../hash.js';

export const WOODLAND_DISTANCE = 8;

// 一つの草房に異なる向きの細い葉を重ねる。Rは葉脈と陰、Gは葉ごとの色むら、
// Bは露がつく葉先。カメラに正対させず、茎の向きと根元を庭に固定する。
function tuftTexture() {
  const n = 256, width = n * 4, height = n * 2;
  const image = new Uint8Array(width * height * 4);
  for (let patch = 0; patch < 8; patch++) {
    const at = (x, y) => 4 * ((x + patch % 4 * n) + (y + (patch >> 2) * n) * width);
    const noise = (i, k) => hash(i, k, patch * 5869) / 4294967296;
    for (let i = 0; i < 22; i++) {
      const origin = 68 + noise(i, 0) * 120;
      const reach = 12 + 232 * noise(i, 1) - origin;
      const bend = (noise(i, 2) - .5) * 89;
      const rise = (79 + noise(i, 3) * 158) * (1 - Math.abs(reach) / 550);
      const shade = .57 + .43 * noise(i, 4);
      const radius = 1.6 + noise(i, 5) * 2.7;
      const color = 255 * noise(i, 6);
      for (let j = 0; j <= 440; j++) {
        const t = j / 440;
        const x = origin + reach * t * t + bend * t * (1 - t);
        const y = rise * (t + .61 * Math.abs(reach / 120) * t * (1 - t));
        const r = radius * (.24 + .76 * (1 - t ** 2));
        const row = Math.floor(y);
        for (let k = Math.ceil(x - r); k <= x + r; k++) {
          const u = (k - x) / r;
          const vein = .68 + .26 * (u < 0 ? 1 : 0) + .31 * u * u;
          const index = at(k, row);
          image[index] = Math.min(255, 216 * shade * vein * (.48 + .82 * t));
          image[index + 1] = color;
          image[index + 2] = j > 430 && i % 4 === 1 ? 255 : 0;
          image[index + 3] = 255;
        }
      }
    }
  }
  const texture = new THREE.DataTexture(image, width, height);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createMeadow(field, base, clock, sub) {
  const span = 22;
  const geometry = new THREE.InstancedBufferGeometry();
  const total = span * span * 70;
  const roots = new Float32Array(total * 4);
  for (let i = 0; i < total; i++) {
    const h = hash(i, 621), v = hash(i, 371);
    roots[i * 4] = (h & 65535) / 65536;
    roots[i * 4 + 1] = (h >>> 16) / 65536;
    roots[i * 4 + 2] = .69 + (v & 65535) / 65536;
    roots[i * 4 + 3] = (v >>> 16) / 65536 + i % 2;
  }
  geometry.setAttribute('blade', new THREE.InstancedBufferAttribute(roots, 4));
  const positions = [], indices = [];
  // 折れ目のないよう途中で二度しならせ、株元だけを土に埋める。
  for (let i = 0; i <= 3; i++) {
    for (const side of [-1, 1]) positions.push(side * .5, i / 3, (i / 3) ** 2 * .3);
    const k = i * 2;
    if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array(8).fill([0, 1, 0]).flat(), 3));
  geometry.setIndex(indices);
  geometry.instanceCount = total;
  const atlas = tuftTexture();
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true });
  const center = new THREE.Vector2();
  const snail = new THREE.Vector3();
  const dew = { value: 0 };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      groundField: { value: field }, tufts: { value: atlas }, shade: { value: base },
      eyeCenter: { value: center }, snail: { value: snail }, clock, dew,
    });
    shader.vertexShader = `
      attribute vec4 blade;
      uniform sampler2D groundField;
      uniform vec3 shade;
      uniform vec2 eyeCenter;
      uniform vec3 snail;
      uniform float clock;
      varying vec3 grassTint;
      varying vec3 leafUV;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      // 草房の間に、足元を近くから眺めたときにも一本ずつ曲がる葉を混ぜる。
      float single = step(1., blade.w);
      float farBlade = step(.74, fract(blade.x * 139.75 + blade.y * 57.04)) * (1. - single);
      float span = ${span}. * (1. + farBlade - .36 * single);
      vec2 offset = mod(blade.xy * span - eyeCenter + span * .5, span) - span * .5;
      vec2 root = offset + eyeCenter;
      vec2 fieldSize = vec2(textureSize(groundField, 0));
      vec2 uvGround = (root * ${sub}. + ${sub}.5) / fieldSize;
      vec4 meadow = texture2D(groundField, uvGround);
      // テクスチャが終わる外側の1マスから林まで、地面と同じ割合で乾いた草色を薄める。
      vec2 bounds = (fieldSize - 1.) / ${sub}. - 2.;
      vec2 outside = max(-root, root - bounds);
      meadow.g *= 1. - smoothstep(1., ${WOODLAND_DISTANCE}., max(outside.x, outside.y));
      float height = position.y;
      float patchNoise = sin(root.y * 2.74 + root.x * 1.45) * cos(root.x * 2.81 - root.y * 1.64);
      float edge = length(offset) + patchNoise;
      float rim = 1. - smoothstep(.19 * span, .5 * span, edge);
      float size = rim * meadow.r * (.84 + .16 * blade.z) * (1. + .44 * farBlade);
      float lengthY = (.24 + .041 * single) * blade.z * (1. + patchNoise * .46);
      // 紹介中のカタツムリの足元だけ、株元と葉幅を保ったまま草丈を徐々に低くする。
      if (snail.z > 0.) lengthY *= mix(.32, 1., smoothstep(.4, 1.45, distance(root, snail.xy)));
      float turn = blade.w * 6.283;
      float breadth = mix(.58, .023 * (1. - .96 * height * height), single);
      vec2 tilt = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (position.xz * vec2(breadth, lengthY));
      float wind = sin(root.x * 1.35 + root.y * .83 - clock * 1.7);
      tilt.x += (wind * .051 + .022 * sin(root.y * 4. - clock * 2.)) * height * height;
      vec3 transformed = vec3(root.x + tilt.x * size, meadow.b - .51 + height * lengthY * size, root.y + tilt.y * size);
      float group = floor(fract(blade.w * 47.9) * 8.);
      leafUV = vec3((vec2(mod(group,4.),floor(group*.25)) + vec2(position.x + .5, height)) / vec2(4.,2.),
        (1. - single) * fract(blade.z * 13.8) - single * (.01 + height));
      vec3 green = mix(shade, vec3(.52,.37,.104), meadow.g * 1.65);
      grassTint = green * (.46 + height * .92) * (.69 + blade.z * .21)
        + vec3(.024,.047,.021) * height * height;
      grassTint *= 1. - meadow.a * .39;
    `);
    shader.fragmentShader = `
      varying vec3 grassTint;
      varying vec3 leafUV;
      uniform float dew;
      uniform sampler2D tufts;
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
        vec4 tuft = texture2D(tufts, leafUV.xy, -.35);
        if (leafUV.z < 0.) {
          float ridge = abs(fract(leafUV.x * 4.) - .5);
          tuft = vec4(.43 + .52 * ridge, .56, 0., 1.);
        }
        // 縮小時も葉の占める割合を残し、縁をマルチサンプルでなじませる。
        if (tuft.a < .10) discard;
        diffuseColor.a = smoothstep(.10,.61,tuft.a);
        vec3 bladeColor = mix(vec3(.63,.88,1.04),vec3(1.21,1.09,.75),tuft.g / tuft.a);
        float shine = tuft.b * dew * (.6 + .4 * leafUV.z);
        diffuseColor.rgb *= grassTint * bladeColor * (.49 + .77 * tuft.r / tuft.a) + vec3(shine * 2.1);
      `)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal *= faceDirection;');
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return {
    mesh,
    update(frame) {
      center.set(frame.center.x, frame.center.z);
      const guest = frame.watchedGuest;
      if (guest && frame.world.outings.guest?.kind === 'snail' && !frame.camera.isOrthographicCamera) {
        snail.set(guest.x, guest.z, 1);
      } else snail.set(0, 0, 0);
      dew.value = frame.world.weather === 'rain' ? 1 : .28 + .68 * (1 - Math.max(0, frame.altitude));
      mesh.visible = !frame.camera.isOrthographicCamera;
      geometry.instanceCount = frame.range > 22 ? Math.floor(total / 2) : total;
    },
    dispose() { atlas.dispose(); },
  };
}
