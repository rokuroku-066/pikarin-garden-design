import * as THREE from '../../vendor/three.module.js';
import { GLOWING } from '../../simulation/living-light.js';
import { FIREFLY_FADE_TICKS } from '../../simulation/fireflies.js';
import { fireflyPulse, reflectedPetals } from '../fireflies.js';
import { nightPaths } from '../living-light.js';
import { clamp } from '../../core/config.js';
import { actorView } from '../../simulation/actors.js';
import { lightSharingPose, SHARE_LIGHT_TICKS } from '../../character/flower-light.js';
import { flowerTip } from './grove.js';
import { createCampfire } from './campfire.js';

// 予約や移動中には発光させない。光の行き先は描画に使った実際の花の先端。
export function giftLight({ world, focus, residents, reduced }) {
  const subject = residents.find(r => r.figure === focus);
  if (!subject || focus.pose?.moving || subject.actor.character.action !== 'shareLight') return;
  const pose = lightSharingPose(actorView(world, subject.actor));
  if (!pose) return;
  const { x, z, size } = subject;
  const flower = flowerTip(pose.flower);
  const side = Math.sign(flower.x - x);
  const origin = new THREE.Vector3(x + side * .556 * size, .376 * size + .03, z);
  const age = subject.actor.character.actionTicks;
  const strength = reduced ? 1 : THREE.MathUtils.smoothstep(Math.min(age, SHARE_LIGHT_TICKS - age), 0, 6);
  return { origin, flower, side, strength };
}

// 両手から弧を描いて集まり、誕生後は子の周りでほどける。同じ表示時刻なら同じ粒を描く。
function birthLight({ target: { x, z }, gathering, progress, hands }, time, orb, spark) {
  const height = .56;
  if (gathering) {
    orb.position.set(x, height, z);
    orb.scale.setScalar(.066 + .255 * progress);
    spark(x, height, z, 1.1 + .67 * progress, 0xffa523, 1.5 + 2.4 * progress);
    for (const hand of hands) {
      spark(hand.x, hand.y, hand.z, .57, 0xffad3e, .42);
      for (let i = 0; i < 12; i++) {
        const t = (time * .76 + i / 12) % 1;
        const angle = i * 2.4 + t * 5;
        const spread = Math.sin(t * Math.PI);
        spark(hand.x + (x - hand.x) * t + .18 * spread * Math.cos(angle),
          hand.y + (height - hand.y) * t + (.048 + .069 * Math.cos(angle)) * spread,
          hand.z + (z - hand.z) * t + .18 * spread * Math.sin(angle),
          .21 + .12 * spread, i % 2 ? 0xffbb40 : 0xffec8d, .78);
      }
    }
  }
  const fade = gathering ? progress : clamp(1 - progress * 1.7);
  if (!fade) return;
  for (let i = 0; i < 25; i++) {
    const a = i * 2.4 + time * .69;
    const r = (gathering ? .52 : .58 + .54 * (1 - fade)) * (.85 + .15 * Math.cos(a * 3));
    const y = height + .32 * Math.sin(i * 4 + time * 1.3) + (gathering ? 0 : .24 * (1 - fade));
    spark(x + Math.cos(a) * r, y, z + Math.sin(a) * r,
      i % 3 ? .28 : .46, i % 2 ? 0xffce43 : 0xffef9f, fade);
  }
}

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
  // 球の内側を通る光ほど明るい。どの方向から見ても白い芯から金色の縁へなじませる。
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 outward, eye;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        outward = normalMatrix * normal;
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 outward, eye;
      void main() {
        float depth = max(0., dot(normalize(outward), normalize(eye)));
        vec3 core = mix(vec3(1.65,.56,.035), vec3(5.8,4.7,3.1), pow(depth, 4.));
        gl_FragColor = vec4(core, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  orb.name = 'birth-light';
  scene.add(sparks, orb);
  const tint = new THREE.Color(), matrix = new THREE.Matrix4();
  function spark(x, y, z, radius, color, brightness) {
    if (sparks.count === sparks.instanceMatrix.count || brightness < .005) return;
    sparks.setColorAt(sparks.count, tint.set(color).multiplyScalar(brightness));
    sparks.setMatrixAt(sparks.count++, matrix.makeScale(radius, radius, radius).setPosition(x, y, z));
  }
  const campfire = createCampfire(scene, spark);
  let lastWorld, lastTick, paths;
  return frame => {
    const { world, day, time, center, range, residents, gift, grove, birth } = frame;
    sparks.count = 0;
    campfire(frame);
    orb.visible = !!birth?.gathering;
    if (birth) birthLight(birth, time, orb, spark);
    if (lastWorld !== world || lastTick !== world.tick) {
      paths = nightPaths(world);
      lastWorld = world;
      lastTick = world.tick;
    }
    for (const { center: p, color, glow } of grove.lanterns) {
      spark(p.x, p.y, p.z, 1.08, color, glow);
    }
    if (gift) {
      const { origin, flower, strength } = gift;
      spark(origin.x, origin.y, origin.z, .98, 0xffaa35, strength * .86);
      spark(flower.x, flower.y, flower.z, .69, 0xffc15e, strength * .32);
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
