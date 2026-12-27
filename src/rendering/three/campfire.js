import * as THREE from '../../vendor/three.module.js';
import { CAMPFIRE_TICKS } from '../../simulation/campfire.js';
import { fraction, point, radial, tau } from './botany.js';

const stoneColors = ['#827670', '#a79785', '#797580', '#9d8d81'];

// 小枝と石は草木と一緒に描き、炎と火の粉だけをフレームごとに動かす。
export function drawHearth(parts, fire, target) {
  const center = point(fire.x + .5, 0, fire.y + .5);
  const variation = (i, field) => fraction(fire.litTick, i, field);
  parts.shade(center, .94);
  for (let i = 0; i < 12; i++) {
    const angle = (i + .15 * variation(i, 0)) * tau / 12;
    const height = .089 + .062 * variation(i, 1);
    const stone = radial(center, angle, .72 + .066 * variation(i, 2), height * .47);
    parts.shade(point(stone.x, 0, stone.z), .29);
    parts.oval(stone, stoneColors[i % stoneColors.length], .17 + .042 * variation(i, 3), height,
      .128 + .061 * variation(i, 4), 'hearthStone', angle + .5 * Math.sin(i * 7));
  }
  // 炭の下を赤く光らせ、割れ目と縁から熾火をのぞかせる。
  parts.oval(center, '#301e20', .54, .045, .54, 'hearthStone');
  for (let i = 0; i < 34; i++) {
    const angle = i * 2.4, r = .072 + .057 * variation(i, 5);
    const coal = radial(center, angle, .45 * Math.sqrt(i / 34), .055);
    parts.oval(coal, i % 3 ? '#ff5110' : '#a41b08', r, r * .58, r * .86, 'lantern');
    coal.y += r * .22;
    parts.oval(coal, '#311c21', r * 1.08, r * .65, r * .76, 'hearthStone', angle);
  }
  // 枝の片端を接地させ、炭化した先を中央で交差させる。
  for (let i = 0; i < 6; i++) {
    const angle = (i + .3 * variation(i, 6)) * tau / 6;
    const radius = .077 + .036 * variation(i, 7);
    const foot = radial(center, angle, .51 + .05 * variation(i, 8), radius);
    const end = radial(center, angle + .78, -.16, .26 + .11 * variation(i, 9));
    const charred = foot.clone().lerp(end, .47);
    parts.rod(foot, charred, radius, '#68331f');
    parts.rod(charred, end, radius * .84, '#301c1b');
    parts.rod(foot.clone().lerp(end, -.039), foot, radius * .68, '#db9550');
  }
  center.y = .54;
  target(fire, center, .55);
}

// 下から上へうねりを送り、周りの炎は少しずつ中心へ巻き込む。
// 炎の重なる中心ほど明るく、薄い縁や先端に向かって赤くする。
function flameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      uniform float time;
      varying float heat;
      void main() {
        float h = .5 + .5 * position.y;
        float id = float(gl_InstanceID);
        float wave = 9. * h - time * 6.7 + id * 2.4;
        float width = (1. - h) * (1.55 + .22 * sin(wave) + .14 * cos(wave * 1.7));
        vec3 p = vec3(position.x * width, h, position.z * width);
        p.xz += h * vec2(.41 * sin(wave) + .19 * sin(1.6 * wave), .34 * cos(wave));
        if (gl_InstanceID > 0) p.z -= h * h * .63;
        p = (instanceMatrix * vec4(p, 1.)).xyz;
        p.xz += h * h * vec2(.095 * sin(time * 3.3), .066 * cos(time * 4.1));
        vec4 eye = modelViewMatrix * vec4(p, 1.);
        vec3 outward = normalize(instanceMatrix[0].xyz) * normal.x +
          normalize(instanceMatrix[2].xyz) * normal.z + vec3(0., normal.y, 0.);
        float depth = max(0., dot(normalize(normalMatrix * outward), normalize(-eye.xyz)));
        heat = 1.02 - .45 * h - .58 * p.y - .84 * length(p.xz) + .15 * depth + .037 * sin(wave);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying float heat;
      void main() {
        vec3 tint = mix(vec3(1.32, .07, .004), vec3(2.54, .86, .025), smoothstep(-.02, .66, heat));
        tint = mix(tint, vec3(4.2, 3.5, .93), smoothstep(.5, .91, heat));
        gl_FragColor = vec4(tint, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

export function createCampfire(scene, spark) {
  const flames = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 30), flameMaterial(), 8);
  const heat = new THREE.PointLight(0xff963e, 0, 5);
  const tip = new THREE.Object3D();
  flames.name = 'campfire';
  scene.add(flames, heat);
  return ({ world, reduced, time, fraction: tickFraction = 0, grove, targets }) => {
    const fire = world.campfire;
    flames.visible = !!fire && grove.visible(fire);
    if (!flames.visible) {
      heat.intensity = 0;
      return;
    }
    const x = fire.x + .5, z = fire.y + .5;
    const t = reduced ? 0 : time;
    const age = world.tick - fire.litTick + tickFraction;
    const burn = reduced ? 1 : .48 + .52 * THREE.MathUtils.smoothstep(Math.min(age * 2, CAMPFIRE_TICKS - age), 0, 16);
    const flicker = Math.sin(t * 8) * .091 + Math.sin(t * 13.4) * .052;
    heat.position.set(x, .78 + flicker * .32, z);
    heat.intensity = 5.8 * (1 + flicker) * burn;
    flames.material.uniforms.time.value = t;
    // 勢いが弱いときも、枝の上に細い炎が残るようにする。
    const spread = .62 + .38 * burn;
    flames.position.set(x, .29 - .18 * burn, z);
    flames.scale.set(spread, burn, spread);
    const height = 1.16 + flicker;
    // 火床からはみ出す炎の先を押したときも、奥の地面ではなく焚火を調べる。
    targets?.push({ x, y: flames.position.y + height * burn - .18, z,
      radius: .35, tile: { x: fire.x, y: fire.y } });
    for (let i = 0; i < flames.count; i++) {
      const angle = i * tau / (flames.count - 1), phase = t * (5.4 + .25 * i) + i * 2.4;
      const radius = i ? .237 + .034 * Math.sin(phase) : 0;
      tip.position.set(radius * Math.sin(angle), 0, radius * Math.cos(angle));
      tip.rotation.y = angle;
      const width = i ? .13 + .019 * Math.cos(phase) : .27;
      tip.scale.set(width, i ? .79 + .22 * Math.cos(phase) + flicker : height, width);
      tip.updateMatrix();
      flames.setMatrixAt(i, tip.matrix);
    }
    flames.instanceMatrix.needsUpdate = true;
    flames.boundingSphere = null;
    spark(x, .24 + .46 * burn, z, 2.95, 0xff721c, (.74 + flicker) * burn);
    for (let i = 0; i < 8; i++) {
      const angle = i * tau / 8;
      spark(x + .36 * Math.sin(angle), .15, z + .36 * Math.cos(angle),
        .73, 0xff4c12, (.38 + .12 * Math.sin(t * 4 + i * 2.4)) * burn);
    }
    for (let i = 0; i < 15; i++) {
      const rise = (t * (.52 + .023 * i) + i * .618) % 1;
      const angle = i * 2.4 + rise * 2 + .26 * Math.sin(rise * 9 + i);
      const r = .28 + rise * (.14 + .19 * Math.cos(i));
      spark(x + r * Math.sin(angle), .34 + rise * (1.64 + .31 * Math.sin(i * 3.8)) * burn, z + r * Math.cos(angle),
        (.17 + .045 * Math.cos(i * 7)) * (1 - rise * .64), i % 2 ? 0xff8824 : 0xffc347,
        Math.sin(rise * Math.PI) * 1.95 * burn);
    }
  };
}
