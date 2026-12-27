import * as THREE from '../../vendor/three.module.js';
import { clamp, ENVIRONMENT_INTERVAL } from '../../core/config.js';
import { hashString } from '../../core/random.js';
import { midgeDensity } from '../../simulation/coevolution.js';
import { FLOWER_SEED_FLIGHT } from '../../simulation/dispersal.js';
import { createSeedMotion } from '../emergence.js';
import { pondFish } from '../fish.js';
import { createVisitors } from './visitors.js';
import { birdModel, fishModel } from './birds-and-fish.js';
import { createInsects } from './insects.js';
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
  const rest = snail ? .78 : g.kind === 'frog' ? .31 : .46;
  const turn = Math.atan2(dx, dz) - rest;
  const weight = time && (dx || dz) ? THREE.MathUtils.smoothstep(age, 0, 1)
    * (1 - THREE.MathUtils.smoothstep(age, duration, duration + 2)) : 0;
  return { x, y, z, eyeY, progress, yaw: rest + weight * Math.atan2(Math.sin(turn), Math.cos(turn)) };
}

// 目や手足などの丸い部品は、種類をまたいで一度に描く。
export function createWildlife(scene) {
  const bodies = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14),
    new THREE.MeshStandardMaterial({ roughness: .69 }), 2400);
  bodies.castShadow = bodies.receiveShadow = true;
  bodies.frustumCulled = false;
  scene.add(bodies);
  const visitors = createVisitors(scene);
  const bugs = createInsects(scene);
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
  function model(basis) {
    return (color, dx, y, dz, w, h, d, angle, tilt, turn) =>
      part(color, dx, y, dz, w, h, d, angle, tilt, turn, basis);
  }
  const heading = new THREE.Matrix4();
  const facing = (x, z, yaw) => model(heading.makeRotationY(yaw).setPosition(x, 0, z));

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
      birdModel(facing(x, z, yaw), { tall, flight, wing, time, y, heritage: b.heritage });
    }
  }

  const visited = new WeakMap();
  function insects(frame) {
    bugs.begin();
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
      bugs.butterfly(model, p, b.id, a, color, hind);
    }
    for (const flower of world.flowers) {
      if (flower.phase !== 'bloom' || !grove.visible(flower) || midgeDensity(world, flower) < .1 + flower.id % 5 / 8) continue;
      const pos = flowerTip(flower), a = time * 3 + flower.id;
      const x = pos.x + .27 * Math.sin(a), z = pos.z + .22 * Math.cos(a), y = pos.y + .19 + .096 * Math.sin(2 * a);
      bugs.midge(part, x, y, z, a);
    }
    bugs.fireflies(part, frame);
    bugs.end();
    for (const seed of world.flowerSeeds) {
      const p = seedPosition(world, seed, time, fraction);
      const y = .045 + p.flight / FLOWER_SEED_FLIGHT
        + .07 * clamp(p.flight / ENVIRONMENT_INTERVAL) * Math.sin(time * 2 + seed.id);
      part(0x9e5425, p.x + .5, y, p.y + .5, .04, .06, .04);
      if (p.flight || seed.journey) part(0xfffcea, p.x + .5, y + .092, p.y + .5, .105, .044, .09);
    }
  }

  return frame => {
    bodies.count = 0;
    const { world, time } = frame;
    insects(frame);
    visitors(frame, model);
    birds(frame);
    for (const f of pondFish(world, hashString(world.config.seed), time * 1000)) {
      fishModel(facing(f.x, f.z, f.yaw), f);
    }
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
    bodies.visible = bodies.count > 0;
    if (bodies.visible) bodies.instanceMatrix.needsUpdate = bodies.instanceColor.needsUpdate = true;
  };
}
