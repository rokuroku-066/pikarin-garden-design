import * as THREE from '../../vendor/three.module.js';
import { hash } from '../pixels.js';

// 遠くの樹冠の隙間を周期的な濃淡として持つ。幹や葉が落とす近くの影とは別に使う。
export function canopyTexture() {
  const width = 512;
  const data = new Uint8Array(width * width);
  const ease = x => x * x * (3 - 2 * x);
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    let value = 0;
    for (let size = 128, strength = .63; size >= 2; size /= 2, strength *= .76) {
      const period = width / size;
      const left = Math.floor(x / size), right = (left + 1) % period;
      const top = Math.floor(y / size), bottom = (top + 1) % period;
      const u = ease(x / size - left), v = ease(y / size - top);
      const a = hash(left, top, size) * (1 - u) + hash(right, top, size) * u;
      const b = hash(left, bottom, size) * (1 - u) + hash(right, bottom, size) * u;
      value += ((a * (1 - v) + b * v) / 4294967296 - .5) * strength;
    }
    data[x + y * width] = THREE.MathUtils.clamp(130 + 276 * value, 0, 255);
  }
  const texture = new THREE.DataTexture(data, width, width, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// 深度から復元した位置を太陽・月の方向へ投影する。視点を回しても光の斑点は地面からずれない。
export const canopyShader = `
  uniform sampler2D canopy;
  uniform vec3 sunlight, eye, subject;
  uniform vec4 air;
  uniform mat4 unproject;
  float gaps(vec2 uv, float level) {
    return textureLod(canopy, uv, level).r;
  }
  vec3 underTrees(vec3 color, vec3 world) {
    float day = air.x, clear = air.y;
    vec2 direction = sunlight.xz / sunlight.y;
    vec2 shadow = (world.xz + (6. - world.y) * direction) / 17.;
    shadow += .003 * sin(air.z * .58 + shadow.yx * 13.);
    vec2 ray = (eye.xz - world.xz - (eye.y - world.y) * direction) / 17.;
    float pattern = gaps(shadow, .5);
    float leaves = gaps(shadow.yx * 1.6 + .17, .8);
    float light = smoothstep(.33,.69,pattern * .78 + leaves * .34);
    float ground = 1. - smoothstep(.4, 2.5, world.y);
    float nearGarden = 1. - smoothstep(focus+3.,focus+12.,distance(world,eye));
    float nearActor = 1. - smoothstep(.62,1.45,distance(subject,world));
    float direct = clear * ground * (1. - .9 * nearActor) * (1. - .6 * air.w) * nearGarden;
    vec3 shade = mix(vec3(.50,.55,.68),vec3(1.48,1.35,1.06),light);
    color *= mix(vec3(1.),shade,direct);
    // 沿った方向ほど強く見える光芒。色は昼の逆光から青い月明かりまで変わる。
    float shafts = 0.;
    float span = min(.87, 4.8 / max(1.,distance(world,eye)));
    for (int n=0; n<8; n++) {
      float t = span * (.07 + .12 * float(n));
      shafts += smoothstep(.61,.83,gaps(shadow + t * ray,2.2));
    }
    float mist = min(1.,distance(world,eye)*.11) * clear * (1.-.76*nearActor);
    float forward = max(0.,dot(normalize(world-eye),sunlight));
    shafts *= mist * (.055 + .18 * forward * forward) * nearGarden;
    color += mix(vec3(.012,.052,.125),vec3(.094,.078,.043),day) * shafts;
    return color;
  }
`;
