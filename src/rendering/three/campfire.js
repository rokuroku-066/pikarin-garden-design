import * as THREE from '../../vendor/three.module.js';
import { CAMPFIRE_TICKS } from '../../simulation/campfire.js';
import { point, radial, tau } from './botany.js';

// 小枝と石は草木と一緒に描き、炎と火の粉だけをフレームごとに動かす。
export function drawHearth(parts, fire, target) {
  const center = point(fire.x + .5, 0, fire.y + .5);
  parts.shade(center, .94);
  for (let i = 0; i < 11; i++) {
    const r = .188 + .025 * Math.cos(3 * i);
    const stone = radial(center, i * tau / 11, .71 + .026 * Math.sin(i * 4), .059);
    parts.shade(point(stone.x, 0, stone.z), r * 1.58);
    parts.oval(stone, i % 3 ? '#958577' : '#bba189', r, .68 * r, r, 'stone');
  }
  for (let i = 0; i < 3; i++) {
    const angle = .2 + i * Math.PI / 3;
    const foot = radial(center, angle, .59, .124);
    const end = radial(center, angle, -.56, .166 + i * .116);
    parts.rod(foot, end, .113, '#5b301e');
    // 断面を炭の縁よりひとまわり小さくする。
    for (const tip of [foot, end]) {
      const cut = tip.clone().lerp(tip === foot ? end : foot, -.023);
      parts.rod(cut, tip, .07, '#db9550');
    }
  }
  center.y = .54;
  target(fire, center, .55);
}

// 球の上半分を細く曲げて炎の先を作り、根元ほど黄白色に光らせる。
function flameGeometry() {
  const geometry = new THREE.SphereGeometry(1, 12, 15);
  const p = geometry.attributes.position, colors = [];
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 1) / 2;
    const width = 1.52 * (1 - t);
    const bend = t * (.58 - .52 * Math.sin(t * tau));
    p.setXYZ(i, p.getX(i) * width + bend, t, p.getZ(i) * width);
    colors.push(2.2 - t, .064 + 1.52 * (1 - t) ** 2, .01 + .38 * (1 - t) ** 5);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

export function createCampfire(scene, spark) {
  const flames = new THREE.InstancedMesh(flameGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), 6);
  const heat = new THREE.PointLight(0xff963e, 0, 5);
  const tip = new THREE.Object3D();
  flames.name = 'campfire';
  scene.add(flames, heat);
  return ({ world, reduced, time, grove }) => {
    const fire = world.campfire;
    flames.visible = !!fire && grove.visible(fire);
    if (!flames.visible) {
      heat.intensity = 0;
      return;
    }
    const x = fire.x + .5, z = fire.y + .5;
    const t = reduced ? 0 : time;
    const age = world.tick - fire.litTick;
    const burn = reduced ? 1 : .48 + .52 * THREE.MathUtils.smoothstep(Math.min(age * 2, CAMPFIRE_TICKS - age), 0, 16);
    const flicker = Math.sin(t * 8) * .091 + Math.sin(t * 13.4) * .052;
    heat.position.set(x, .78 + flicker * .32, z);
    heat.intensity = 5.8 * (1 + flicker) * burn;
    flames.position.set(x, .18, z);
    flames.scale.set(1, burn, 1);
    for (let i = 0; i < flames.count; i++) {
      const angle = i * tau / 5, phase = t * 6.4 + i * 2.4;
      const radius = i ? .25 : 0;
      tip.position.set(radius * Math.sin(angle), 0, radius * Math.cos(angle));
      tip.rotation.y = angle + Math.sin(phase * .62);
      const width = i ? .14 : .29;
      tip.scale.set(width, i ? .58 + .15 * Math.cos(phase) + flicker : 1.07 + flicker, width);
      tip.updateMatrix();
      flames.setMatrixAt(i, tip.matrix);
    }
    flames.instanceMatrix.needsUpdate = true;
    flames.boundingSphere = null;
    spark(x, .65 * burn, z, 2.95, 0xff721c, (.81 + flicker) * burn);
    for (let i = 0; i < 9; i++) {
      const rise = (t * (.53 + .04 * i) + i * .618) % 1;
      const angle = i * 2.4 + rise * 2;
      const r = .24 + rise * .22;
      spark(x + r * Math.sin(angle), .42 + rise * 1.37 * burn, z + r * Math.cos(angle),
        .19 * (1 - rise * .53), 0xffb238, Math.sin(rise * Math.PI) * 1.42 * burn);
    }
  };
}
