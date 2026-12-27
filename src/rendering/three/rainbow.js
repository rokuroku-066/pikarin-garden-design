import { MathUtils } from '../../vendor/three.module.js';
import { RAINBOW_TICKS } from '../../simulation/seasons.js';

export function rainbowStrength(world, fraction = 0) {
  const start = world.seasons.rainbow;
  if (start == null) return 0;
  const age = world.tick - start + fraction;
  return MathUtils.smoothstep(age, 0, 12) * MathUtils.smoothstep(RAINBOW_TICKS - age, 0, 45);
}

export const rainbowShader = `
  uniform float rainbow;
  vec3 rainbowLight(vec3 color, float dist, vec3 world) {
    // 画面高を単位に、裾の間隔と頂点からの高さで円を決める。横長でも帯の太さを保つ。
    float aspect = units.y / units.x;
    float span = .45 * aspect;
    float rise = min(.52, span);
    float radius = (span * span + rise * rise) / (2. * rise);
    float y = .88 - coords.y;
    vec2 p = vec2((coords.x - .5) * aspect, y - radius);
    float t = .5 + (radius - length(p)) / .052;
    float light = rainbow * (1. - smoothstep(.04, rise, y));
    light *= smoothstep(.78, 1.26, dist / focus) * smoothstep(.95, 1.7, distance(world, subject));

    // 外側を赤、内側を紫にし、色が重なるところと内縁に淡い散乱光を残す。
    vec3 spectrum = vec3(1. - smoothstep(.16,.56,t) + .58 * smoothstep(.73,1.03,t),
      smoothstep(-.10,.36,t) * (1. - smoothstep(.48,.97,t)), smoothstep(.35,.77,t));
    float band = smoothstep(-.42,.16,t) * (1. - smoothstep(.67,1.38,t));
    float haze = smoothstep(-.86,.65,t) * (1. - smoothstep(.65,3.1,t));
    return color + light * (band * (.30 * spectrum + .042 - .27 * color) + .060 * haze);
  }
`;
