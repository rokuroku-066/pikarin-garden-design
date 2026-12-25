import * as THREE from '../../vendor/three.module.js';
import { GLOWING } from '../../simulation/living-light.js';
import { FIREFLY_FADE_TICKS } from '../../simulation/fireflies.js';
import { fireflyPulse, reflectedPetals } from '../fireflies.js';
import { nightPaths } from '../living-light.js';
import { clamp } from '../../core/config.js';

// 小さな光を一枚のインスタンス群にまとめる。草の光は歩行履歴、蛍は生体の明滅に従う。
export function createLight(scene) {
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 tint;
      varying vec2 coords;
      void main(){
        vec4 p = modelViewMatrix * instanceMatrix * vec4(0.,0.,0.,1.);
        p.xy += position.xy * instanceMatrix[0].x;
        gl_Position = projectionMatrix * p;
        tint = instanceColor;
        coords = position.xy * 2.;
      }`,
    fragmentShader: `
      varying vec3 tint;
      varying vec2 coords;
      void main(){
        float d = dot(coords,coords);
        gl_FragColor = vec4(tint * (exp(-d*5.)*.38 + exp(-d*88.)*2.4), 1.);
        #include <colorspace_fragment>
      }`,
    depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  });
  const sparks = new THREE.InstancedMesh(geometry, material, 8192);
  sparks.frustumCulled = false;
  scene.add(sparks);
  const tint = new THREE.Color(), matrix = new THREE.Matrix4();
  function spark(x, y, z, radius, color, brightness) {
    if (sparks.count === sparks.instanceMatrix.count || brightness < .005) return;
    sparks.setColorAt(sparks.count, tint.set(color).multiplyScalar(brightness));
    sparks.setMatrixAt(sparks.count++, matrix.makeScale(radius, radius, radius).setPosition(x, y, z));
  }
  let lastWorld, lastTick, paths;
  return ({ world, day, time, center, range, residents }) => {
    sparks.count = 0;
    if (lastWorld !== world || lastTick !== world.tick) {
      paths = nightPaths(world);
      lastWorld = world;
      lastTick = world.tick;
    }
    for (const f of world.fireflies) {
      const fade = clamp(f.age / FIREFLY_FADE_TICKS) * (f.phase === 'fade' ? f.fadeTicks / FIREFLY_FADE_TICKS : 1);
      const { pulse, company } = fireflyPulse(f, world);
      const glow = (.14 + pulse * .86) * fade;
      const reflection = reflectedPetals(world, f);
      spark(f.x + .5, .75, f.y + .5, .91, reflection?.color ?? 0xddff62, glow * (.36 + .12 * company));
      spark(f.x + .5, .75, f.y + .5, .36, 0xffffb0, glow * 2);
    }
    for (const { actor, size, x, z } of residents) {
      spark(x, size * .46, z, size * 2.6, 0xff9a35, (1 - day) * actor.character.light * .0026);
    }
    for (const [i, tile] of world.tiles.entries()) {
      const { lightGrass, legacyGlow, flowerGlow } = tile;
      if (!lightGrass && !legacyGlow && !flowerGlow) continue;
      const x = i % world.width + .5, z = Math.floor(i / world.width) + .5;
      if (Math.max(Math.abs(x - center.x), Math.abs(z - center.z)) > range) continue;
      if (lightGrass?.strength >= GLOWING && day < 1) {
        const wave = .52 + .48 * Math.cos(time * 1.11 - paths.get(i).depth * .6);
        for (const s of [-1, 1]) spark(x + s * .32, .2, z + s * .12, .51,
          lightGrass.color, (1 - day) * lightGrass.strength * (.3 + wave));
      }
      if (legacyGlow) spark(x, .12, z, .68, legacyGlow.color, legacyGlow.strength * .58);
      if (flowerGlow) spark(x + .11, .14, z - .13, .42, flowerGlow.color, flowerGlow.strength * .58);
    }
    for (const call of world.invention.calls) {
      const age = world.tick - call.tick;
      if (age >= 10) continue;
      for (let i = 0; i < 20; i++) {
        const a = Math.PI * .1 * i, r = time ? .8 + age * .15 : 1.4;
        spark(call.x + .5 + Math.cos(a) * r, .35, call.y + .5 + Math.sin(a) * r, .4, 0xffed95, 1 - age / 10);
      }
    }
    // 最初の発光まで色属性は作られない。空のままシェーダーを初期化しない。
    sparks.visible = sparks.count > 0;
    if (sparks.visible) {
      sparks.instanceMatrix.needsUpdate = true;
      sparks.instanceColor.needsUpdate = true;
    }
  };
}
