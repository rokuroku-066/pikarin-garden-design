import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../../core/config.js';
import { hashString } from '../../core/random.js';
import { midgeDensity } from '../../simulation/coevolution.js';
import { FLOWER_SEED_FLIGHT } from '../../simulation/dispersal.js';
import { flyingSeedPosition } from '../emergence.js';
import { pondFish } from '../fish.js';
import { branchTips, flowerTip } from './grove.js';

// 自動観察の遮蔽判定も、行き先ではなく跳躍中の位置を使う。
export function guestPosition(world, time) {
  const g = world.outings.guest;
  if (!g) return;
  const t = time ? clamp((world.tick - g.moved) / (g.kind === 'snail' ? 40 : 5)) : 1;
  const x = .5 + g.from.x + (g.x - g.from.x) * t;
  const z = .5 + g.from.y + (g.y - g.from.y) * t;
  const y = g.kind === 'snail' ? 0 : Math.sin(t * Math.PI) * (g.kind === 'frog' ? .46 : .19);
  return { x, y, z };
}

// 羽・尾・実も同じ曲面を変形してまとめて描く。個体の移動先は世界側で確定している。
export function createWildlife(scene) {
  const bodies = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9),
    new THREE.MeshStandardMaterial({ roughness: .69 }), 2400);
  bodies.castShadow = bodies.receiveShadow = true;
  bodies.frustumCulled = false;
  scene.add(bodies);
  const pose = new THREE.Object3D();
  const tint = new THREE.Color();
  function part(color, x, y, z, w, h, d, angle = 0, tilt = 0, yaw = 0) {
    if (bodies.count >= bodies.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(tilt, yaw, angle);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    bodies.setColorAt(bodies.count, tint.set(color));
    bodies.setMatrixAt(bodies.count++, pose.matrix);
  }

  function eye(x, y, z) {
    part(0x24191a, x, y, z, .045, .056, .04);
    part(0xfff9df, x - .012, y + .019, z + .034, .014, .014, .012);
  }

  function visitor({ world, guest }) {
    const g = world.outings.guest;
    if (!g) return;
    const { x, y, z } = guest;
    const s = g.x < g.from.x ? -1 : 1;
    if (g.kind === 'snail') {
      part(0xb5a38b, x, .105, z, .42, .105, .14);
      part(0x995222, x - s * .09, .32, z, .29, .29, .19);
      for (let i = 0; i < 28; i++) {
        const a = i * .39, r = i / 121;
        part(0xefaf67, x - s * (.09 + Math.cos(a) * r), .32 + Math.sin(a) * r,
          z + .19 * Math.sqrt(1 - (r / .29) ** 2), .028, .028, .027);
      }
      for (const side of [-1, 1]) {
        part(0xc7b794, x + s * .32, .25, z + side * .07, .023, .14, .023, -.28 * s);
        eye(x + s * .36, .38, z + side * .07);
      }
      return;
    }
    const frog = g.kind === 'frog';
    const coat = frog ? 0x79ac3c : 0xbd5b24;
    const top = y + (frog ? .38 : .6);
    if (!frog) {
      for (let i = 0; i <= 18; i++) {
        const t = i / 18, a = t * Math.PI;
        const r = .093 + .122 * Math.sin(a * .93);
        part(i >= 16 ? 0xe5a66b : 0xb55020, x - s * (.26 + .33 * Math.sin(a)), y + .52 - .35 * Math.cos(a),
          z, r, r * 1.12, r, s * a);
      }
      if (world.landscape.carry) part(0xf05c26, x + s * .4, y + .33, z + .09, .15, .15, .15);
    }
    part(coat, x, y + .28, z, .33, frog ? .22 : .3, .22);
    part(0xffe7b0, x + s * .07, y + .25, z + .09, .245, .185, .154);
    part(coat, x + s * .18, top, z, .27, frog ? .18 : .24, .225);
    for (const sign of [-1, 1]) {
      const ex = x + s * .22 + sign * .125;
      if (frog) part(coat, ex, top + .12, z + .105, .105, .122, .11);
      else {
        part(coat, ex - s * .075, top + .185, z, .072, .147, .062);
        part(0xffd19a, ex - s * .075, top + .228, z + .046, .042, .064, .019);
        part(0xffd99b, x + s * .22 + sign * .044, top - .06, z + .196, .077, .062, .05);
      }
      eye(ex, top + (frog ? .13 : .023), z + .198);
      part(coat, x + sign * .18, y + .1, z + .07, .15, .09, .19);
    }
    if (!frog) part(0x48251b, x + s * .22, top - .025, z + .24, .04, .029, .024);
  }

  function birds({ world, time, grove }) {
    const bird = world.bird;
    const heron = world.coevolution.heron;
    for (const b of [bird, heron]) {
      if (!b) continue;
      const tall = b === heron;
      const flight = !tall && b.phase !== 'perch';
      const s = flight ? b.target.x < b.x ? -1 : 1 : b.x < world.width / 2 ? 1 : -1;
      let x = b.x + .5, y = tall ? .49 : 2 + .08 * Math.sin(time * 4), z = b.y + .5;
      const tree = !tall && world.trees.find(t => t.id === b.treeId);
      if (!tall && !flight && tree && !grove.visible(tree)) continue;
      if (tree) {
        const tip = branchTips(tree)[s > 0 ? 0 : 1] ?? branchTips(tree)[0];
        if (tip) {
          const near = clamp(1 - Math.hypot(b.x - tree.x, b.y - tree.y) / 3);
          x += (tip.x - x) * near;
          y += (tip.y - y) * near;
          z += (tip.z - z) * near;
        }
      }
      const color = tall ? 0xfffef1 : 0x3b87b5;
      const head = y + (tall ? .77 : .4);
      if (tall) part(color, x + s * .21, y + .47, z, .085, .33, .077, -.18 * s);
      part(color, x, y + .21, z, .35, .2, .18);
      part(0xffe5ba, x + s * .075, y + .16, z, .24, .15, .174);
      part(color, x + s * .23, head, z, .16, .15, .15);
      part(0xe89530, x + s * (tall ? .5 : .415), head, z, tall ? .21 : .11, .045, .055);
      if (b.heritage) part(0xde4624, x + s * .49, head - .105, z, .09, .1, .09);
      for (const side of [-1, 1]) {
        part(0x152438, x + s * .27, head + .02, z + side * .135, .037, .037, .034);
        const a = flight ? Math.sin(time * 18) * 1.1 : 0;
        part(tall ? 0xdde7eb : 0x2f73a0, x - s * .1, y + .25 + .17 * Math.sin(a),
          z + side * (.14 + (flight ? .13 * Math.cos(a) : 0)), .25, .11, flight ? .27 : .078, 0, -side * a);
        if (!flight) part(0x6a4726, x + side * .09, y - (tall ? .22 : 0), z,
          .018, tall ? .37 : .1, .019);
      }
    }
  }

  function insects({ time, world, grove }) {
    for (const b of world.butterflies) {
      const plant = b.phase === 'flower' && b.visitTicks && world.flowers.find(f => f.id === b.targetFlowerId);
      if (plant && !grove.visible(plant)) continue;
      const p = plant ? flowerTip(plant) : { x: b.x + .5, z: b.y + .5, y: .83 + .15 * Math.sin(time * 3 + b.id) };
      const v = world.coevolution.visitor;
      const color = v?.id === b.id ? v.color : [0xffbe40, 0xee7297, 0xa999f0][b.id % 3];
      const hind = b.phase !== 'leave' && world.flowers.find(f => f.id === b.lastFlowerId)?.heritage?.color;
      const a = .73 + .6 * Math.sin(time * (plant ? 5 : 21) + b.id);
      part(0x342628, p.x, p.y + .06, p.z, .026, .03, .14);
      for (const s of [-1, 1]) {
        for (const k of [1, .72]) {
          const x = p.x + s * Math.cos(a) * k * .145, y = p.y + .064 + Math.sin(a) * k * .145;
          const z = p.z + (k === 1 ? -.058 : .101);
          part(0x49273b, x, y, z, .173 * k, .012, .121 * k, s * a);
          part(k === 1 ? color : hind || color, x, y, z, .155 * k, .018, .105 * k, s * a);
        }
      }
    }
    for (const flower of world.flowers) {
      if (flower.phase !== 'bloom' || !grove.visible(flower) || midgeDensity(world, flower) < .1 + flower.id % 5 / 8) continue;
      const pos = flowerTip(flower), a = time * 3 + flower.id;
      const x = pos.x + .27 * Math.sin(a), z = pos.z + .22 * Math.cos(a), y = pos.y + .19 + .096 * Math.sin(2 * a);
      part(0xd48116, x, y, z, .045, .036, .04);
      part(0xfffcee, x, y + .033, z, .076, .02, .026);
    }
    for (const seed of world.flowerSeeds) {
      const p = seed.flight > 0 ? flyingSeedPosition(world, seed, time * 1000) : seed;
      const y = .045 + (seed.flight ? seed.flight / FLOWER_SEED_FLIGHT + .07 * Math.sin(time * 2 + seed.id) : 0);
      part(0x9e5425, p.x + .5, y, p.y + .5, .04, .06, .04);
      if (seed.flight || seed.journey) part(0xfffcea, p.x + .5, y + .092, p.y + .5, .105, .044, .09);
    }
  }
  function fish(f) {
    const x = (f.x + 5) / 12, z = (f.y + 3) / 12, s = f.left ? -1 : 1;
    const y = -.11 - .13 * (1 - f.alpha);
    const coat = [0xff612b, 0xfffada, 0xffaf34][f.color];
    const fin = [0xff9a4b, 0x9ecacc, 0xffce63][f.color];
    const w = f.leader ? .235 : .18;
    // 尾の付け根を細くし、振れた側へ二枚のひれを一緒に向ける。
    part(coat, x, y, z, w, .073, .096);
    part(fin, x - s * w * .4, y + .061, z, w * .43, .022, .033);
    part(coat, x - s * w, y, z + f.wag * .018, .087, .039, .036, 0, 0, s * f.wag * .28);
    for (const side of [-1, 1]) {
      const a = f.wag * .44 + side * .63;
      part(fin, x - s * (w + .05 + .08 * Math.cos(a)), y, z + f.wag * .034 + .08 * Math.sin(a),
        .113, .021, .042, 0, 0, s * a);
      part(fin, x - s * .02, y, z + side * .089, .086, .015, .036, 0, 0, s * side * .6);
      part(0x17272a, x + s * w * .61, y + .043, z + side * .05, .019, .019, .019);
    }
  }

  return frame => {
    bodies.count = 0;
    const { world, time } = frame;
    insects(frame);
    visitor(frame);
    birds(frame);
    for (const f of pondFish(world, 12, hashString(world.config.seed), time * 1000)) fish(f);
    for (const m of world.invention.marks) {
      for (const s of [-1, 1]) part(0xb27841, m.x + .5, .105, m.y + .5 + s * .08,
        .03, .33, .027, 0, m.shape === 'cross' ? s * 1.2 : 1.25);
    }
    for (const p of world.squares) {
      const count = p.open ? 12 : 2;
      for (let i = 0; i < count; i++) {
        const a = Math.PI * 2 * i / count;
        part(i % 2 ? 0xf3c368 : 0xffefd1, p.x + .5 + .75 * Math.sin(a), .07, p.y + .5 + .75 * Math.cos(a), .11, .08, .09);
      }
    }
    bodies.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  };
}
