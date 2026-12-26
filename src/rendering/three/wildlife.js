import * as THREE from '../../vendor/three.module.js';
import { clamp, ENVIRONMENT_INTERVAL } from '../../core/config.js';
import { hashString } from '../../core/random.js';
import { midgeDensity } from '../../simulation/coevolution.js';
import { FLOWER_SEED_FLIGHT } from '../../simulation/dispersal.js';
import { createSeedMotion } from '../emergence.js';
import { pondFish } from '../fish.js';
import { branchTips, flowerTip } from './grove.js';

// 自動観察の遮蔽判定も、行き先ではなく跳躍中の位置を使う。
export function guestPosition(world, time, fraction = 0) {
  const g = world.outings.guest;
  if (!g) return;
  const dx = g.x - g.from.x, dz = g.y - g.from.y;
  const snail = g.kind === 'snail', duration = snail ? 40 : 5;
  const age = world.tick - g.moved + fraction;
  const progress = time && (dx || dz) ? clamp(age / duration) : 1;
  const x = .5 + g.from.x + dx * progress;
  const z = .5 + g.from.y + dz * progress;
  const y = snail || progress === 1 ? 0 : Math.sin(progress * Math.PI) * (g.kind === 'frog' ? .46 : .19);
  const eyeY = y + (snail ? .38 : g.kind === 'frog' ? .51 : .623);
  // 胴から両目の中点へ向く角度を進路に合わせ、着地後に顔を戻す。
  const turn = Math.atan2(dx, dz) - (snail ? Math.PI / 2 : Math.atan2(.22, .198));
  const weight = time && (dx || dz) ? THREE.MathUtils.smoothstep(age, 0, 1)
    * (1 - THREE.MathUtils.smoothstep(age, duration, duration + 2)) : 0;
  return { x, y, z, eyeY, progress, yaw: weight * Math.atan2(Math.sin(turn), Math.cos(turn)) };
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
  const seedPosition = createSeedMotion();
  function part(color, x, y, z, w, h, d, angle = 0, tilt = 0, yaw = 0, basis) {
    if (bodies.count >= bodies.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(tilt, yaw, angle);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    if (basis) pose.matrix.premultiply(basis);
    bodies.setColorAt(bodies.count, tint.set(color));
    bodies.setMatrixAt(bodies.count++, pose.matrix);
  }

  // 個体の中心でまとめて回す。目、持ち物、ひれの位置と傾きは体に対して決める。
  function model(x, z, yaw) {
    const basis = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
    return (color, dx, y, dz, w, h, d, angle, tilt, turn) =>
      part(color, dx, y, dz, w, h, d, angle, tilt, turn, basis);
  }

  function visitor({ world, guest }) {
    const g = world.outings.guest;
    if (!g) return;
    const { x, y, z, eyeY, yaw, progress } = guest;
    const piece = model(x, z, yaw);
    function eye(dx, dz) {
      piece(0x24191a, dx, eyeY, dz, .045, .056, .04);
      piece(0xfff9df, dx - .012, eyeY + .019, dz + .034, .014, .014, .012);
    }
    if (g.kind === 'snail') {
      piece(0xb5a38b, 0, .105, 0, .42, .105, .14);
      piece(0x995222, -.09, .32, 0, .29, .29, .19);
      for (let i = 0; i < 28; i++) {
        const a = i * .39, r = i / 121;
        piece(0xefaf67, -.09 - Math.cos(a) * r, .32 + Math.sin(a) * r,
          .19 * Math.sqrt(1 - (r / .29) ** 2), .028, .028, .027);
      }
      for (const side of [-1, 1]) {
        piece(0xc7b794, .32, .25, side * .07, .023, .14, .023, -.28);
        eye(.36, side * .07);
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
        piece(i >= 16 ? 0xe5a66b : 0xb55020, -.26 - .33 * Math.sin(a), y + .52 - .35 * Math.cos(a),
          0, r, r * 1.12, r, a);
      }
      // 埋めた記録は最後の一歩の開始時にできる。胸元の実だけ着地まで残す。
      const burying = progress < 1 && world.landscape.buried.some(p =>
        p.tick === g.moved && p.x === g.x && p.y === g.y);
      if (world.landscape.carry || burying) {
        const lower = burying ? THREE.MathUtils.smoothstep(progress, .7, 1) : 0;
        piece(0xf05c26, .4, y + .33 - .25 * lower, .09, .15, .15, .15);
      }
    }
    piece(coat, 0, y + .28, 0, .33, frog ? .22 : .3, .22);
    piece(0xffe7b0, .07, y + .25, .09, .245, .185, .154);
    piece(coat, .18, top, 0, .27, frog ? .18 : .24, .225);
    for (const sign of [-1, 1]) {
      const ex = .22 + sign * .125;
      if (frog) piece(coat, ex, top + .12, .105, .105, .122, .11);
      else {
        piece(coat, ex - .075, top + .185, 0, .072, .147, .062);
        piece(0xffd19a, ex - .075, top + .228, .046, .042, .064, .019);
        piece(0xffd99b, .22 + sign * .044, top - .06, .196, .077, .062, .05);
      }
      eye(ex, .198);
      piece(coat, sign * .18, y + .1, .07, .15, .09, .19);
    }
    if (!frog) piece(0x48251b, .22, top - .025, .24, .04, .029, .024);
  }

  const flights = new WeakMap();
  function flightPosition({ world, time, fraction = 0 }, animal) {
    if (!time) return animal;
    let step = flights.get(animal);
    if (step?.tick !== world.tick) {
      const from = step?.tick === world.tick - 1 ? step : animal;
      step = { tick: world.tick, fromX: from.x, fromY: from.y, x: animal.x, y: animal.y };
      flights.set(animal, step);
    }
    return { x: THREE.MathUtils.lerp(step.fromX, step.x, fraction),
      y: THREE.MathUtils.lerp(step.fromY, step.y, fraction) };
  }

  function birds(frame) {
    const { world, time, grove } = frame;
    const bird = world.bird;
    const heron = world.coevolution.heron;
    for (const b of [bird, heron]) {
      if (!b) continue;
      const tall = b === heron;
      const flight = !tall && b.phase !== 'perch';
      const pos = flightPosition(frame, b);
      let x = pos.x + .5, y = tall ? .49 : 2 + .08 * Math.sin(time * 4), z = pos.y + .5;
      const tree = !tall && world.trees.find(t => t.id === b.treeId);
      if (!tall && !flight && tree && !grove.visible(tree)) continue;
      // 到着した側の枝を、実をくわえて方向を変えるときにも使う。
      const right = (tree ? tree.x : b.x) < world.width / 2;
      let yaw = right ? 0 : Math.PI;
      let wing = flight ? 1 : 0;
      if (tree) {
        const tips = branchTips(tree);
        const tip = tips[right ? 0 : 1] ?? tips[0];
        if (tip) {
          const gap = Math.hypot(pos.x - tree.x, pos.y - tree.y);
          const near = clamp(1 - gap / 3);
          x += (tip.x - x) * near;
          y += (tip.y - y) * near;
          z += (tip.z - z) * near;
          if (flight) wing = THREE.MathUtils.smoothstep(gap, 0, .64);
        }
      }
      if (flight) {
        const turn = Math.atan2(b.y - b.target.y, b.target.x - b.x) - yaw;
        yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * wing;
      }
      const piece = model(x, z, yaw);
      const color = tall ? 0xfffef1 : 0x3b87b5;
      const head = y + (tall ? .77 : .4);
      if (tall) piece(color, .21, y + .47, 0, .085, .33, .077, -.18);
      piece(color, 0, y + .21, 0, .35, .2, .18);
      piece(0xffe5ba, .075, y + .16, 0, .24, .15, .174);
      piece(color, .23, head, 0, .16, .15, .15);
      piece(0xe89530, tall ? .5 : .415, head, 0, tall ? .21 : .11, .045, .055);
      if (b.heritage) piece(0xde4624, .49, head - .105, 0, .09, .1, .09);
      for (const side of [-1, 1]) {
        piece(0x152438, .27, head + .02, side * .135, .037, .037, .034);
        const a = wing * Math.sin(time * 18) * 1.1;
        piece(tall ? 0xdde7eb : 0x2f73a0, -.1, y + .25 + .17 * Math.sin(a),
          side * (.14 + wing * .13 * Math.cos(a)), .25, .11, .078 + .192 * wing, 0, -side * a);
        if (!flight) piece(0x6a4726, side * .09, y - (tall ? .22 : 0), 0,
          .018, tall ? .37 : .1, .019);
      }
    }
  }

  const visited = new WeakMap();
  function insects(frame) {
    const { time, world, grove, fraction = 0 } = frame;
    for (const b of world.butterflies) {
      const flight = flightPosition(frame, b);
      // 雨などで訪花を中断した場合も、離れるまで直前に寄った芯を起点にする。
      const toFlower = b.phase === 'flower';
      const id = toFlower ? b.targetFlowerId : time ? visited.get(b) : null;
      const plant = world.flowers.find(f => f.id === id);
      const p = new THREE.Vector3(flight.x + .5, .83 + .15 * Math.sin(time * 3 + b.id), flight.y + .5);
      let landing = 0;
      if (plant) {
        const gap = Math.hypot(flight.x - plant.x, flight.y - plant.y);
        landing = 1 - THREE.MathUtils.smoothstep(gap, 0, .78);
        if (landing) p.lerp(flowerTip(plant), landing);
      }
      if (time) {
        if (toFlower && landing) visited.set(b, id);
        else if (!landing) visited.delete(b);
      }
      if (landing === 1 && !grove.visible(plant)) continue;
      const v = world.coevolution.visitor;
      const color = v?.id === b.id ? v.color : [0xffbe40, 0xee7297, 0xa999f0][b.id % 3];
      const hind = b.phase !== 'leave' && world.flowers.find(f => f.id === b.lastFlowerId)?.heritage.color;
      const a = .73 + .6 * THREE.MathUtils.lerp(Math.sin(time * 21 + b.id), Math.sin(time * 5 + b.id), landing);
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
      const p = seedPosition(world, seed, time, fraction);
      const y = .045 + p.flight / FLOWER_SEED_FLIGHT
        + .07 * clamp(p.flight / ENVIRONMENT_INTERVAL) * Math.sin(time * 2 + seed.id);
      part(0x9e5425, p.x + .5, y, p.y + .5, .04, .06, .04);
      if (p.flight || seed.journey) part(0xfffcea, p.x + .5, y + .092, p.y + .5, .105, .044, .09);
    }
  }
  function fish(f) {
    const piece = model(f.x, f.z, f.yaw);
    const y = -.11 - .13 * (1 - f.alpha);
    const coat = [0xff612b, 0xfffada, 0xffaf34][f.color];
    const fin = [0xff9a4b, 0x9ecacc, 0xffce63][f.color];
    const w = f.leader ? .235 : .18;
    // 尾の付け根を細くし、振れた側へ二枚のひれを一緒に向ける。
    piece(coat, 0, y, 0, w, .073, .096);
    piece(fin, -w * .4, y + .061, 0, w * .43, .022, .033);
    piece(coat, -w, y, f.wag * .018, .087, .039, .036, 0, 0, f.wag * .28);
    for (const side of [-1, 1]) {
      const a = f.wag * .44 + side * .63;
      piece(fin, -(w + .05 + .08 * Math.cos(a)), y, f.wag * .034 + .08 * Math.sin(a),
        .113, .021, .042, 0, 0, a);
      piece(fin, -.02, y, side * .089, .086, .015, .036, 0, 0, side * .6);
      piece(0x17272a, w * .61, y + .043, side * .05, .019, .019, .019);
    }
  }

  return frame => {
    bodies.count = 0;
    const { world, time } = frame;
    insects(frame);
    visitor(frame);
    birds(frame);
    for (const f of pondFish(world, hashString(world.config.seed), time * 1000)) fish(f);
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
