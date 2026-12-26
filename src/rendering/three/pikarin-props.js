import * as THREE from '../../vendor/three.module.js';
import { LOOK_AROUND_TICKS } from '../../core/config.js';
import { GESTURE_TICKS } from '../../character/personality.js';
import { heldTreasure } from '../../character/treasures.js';
import { currentVisit } from '../../character/flower-memory.js';
import { flowerTip } from './grove.js';
import { span } from './pikarin-model.js';

const { smoothstep, lerp } = THREE.MathUtils;
const upright = new THREE.Quaternion();

function propGroup(parts, key, petal) {
  const { mesh, tint, materials } = parts;
  const group = new THREE.Group();
  const stem = (...points) => span(mesh(group, 'stalk', tint('#825330')), ...points);
  const leaf = (x, y, z, size, angle) => {
    mesh(group, 'oval', tint('#82a442'), x, y, z, size, size * .44, size * .17).rotation.z = angle;
  };
  switch (key) {
    case 'fruit':
      mesh(group, 'oval', tint('#cf492c'), 0, 0, 0, .103, .096, .103);
      stem(0, .078, 0, .026, .14, 0, .009);
      leaf(.062, .119, 0, .052, .34);
      break;
    case 'leaf':
      stem(-.18, -.092, 0, -.077, -.034, 0, .011);
      leaf(.01, .014, 0, .16, .51);
      for (const side of [-1, 1]) {
        const vein = parts.tint('#bbce64');
        const z = side * .029;
        span(mesh(group, 'stalk', vein), -.122, -.06, z * .56, .01, .014, z, .007);
        span(mesh(group, 'stalk', vein), .01, .014, z, .128, .08, z * .67, .006);
      }
      break;
    case 'twig':
      stem(-.258, -.04, 0, .266, .052, 0, .03);
      stem(.084, .013, 0, .17, .126, 0, .018);
      stem(-.18, .012, .02, .204, .004, .035, .022);
      break;
    case 'seed':
      mesh(group, 'oval', tint('#9d5b29'), 0, 0, 0, .056, .071, .05);
      break;
    case 'petal':
    case 'flower':
      for (let i = 0; i < (key === 'petal' ? 1 : 5); i++) {
        const a = i * 2 * Math.PI / 5;
        mesh(group, 'small', petal, .068 * Math.cos(a), .068 * Math.sin(a), 0, .077, .047, .023).rotation.z = a;
      }
      if (key === 'flower') {
        mesh(group, 'small', materials.light, 0, 0, .02, .038);
        stem(0, -.13, -.015, 0, 0, -.015, .009);
      }
      break;
    case 'stone':
      mesh(group, 'stone', materials.stone, 0, 0, 0, .117, .083, .086);
      mesh(group, 'small', materials.glint, -.043, .059, .055, .019, .009, .008).rotation.z = .54;
      break;
    case 'bead':
      stem(0, .013, 0, 0, .064, -.014, .006);
      stem(0, .064, -.014, 0, .074, -.08, .006);
      mesh(group, 'oval', petal, 0, 0, 0, .031);
      mesh(group, 'small', materials.glint, -.011, .014, .025, .007);
      break;
    case 'tuft':
      mesh(group, 'small', tint('#985623'), -.286, .895, .091, .037, .048, .037);
      for (let i = 0; i < 5; i++) {
        const a = -.5 + i * .36;
        mesh(group, 'small', tint('#fff1d3'), -.31 - .045 * Math.sin(a), .93 + .045 * Math.cos(a), .1,
          .009, .061, .01).rotation.z = a;
      }
      break;
    case 'umbrella':
      // 縁の切れ込みと葉脈をもつ一枚の大葉。柄と葉の角度は別々に調整する。
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const lobe = mesh(group, 'oval', tint(i % 2 ? '#85ae3a' : '#729e34'),
          Math.sin(a) * .46, -.056, Math.cos(a) * .46, .331, .051, .545);
        lobe.rotation.order = 'YXZ';
        lobe.rotation.set(.19, a, 0);
        span(mesh(group, 'stalk', tint('#bfd957')), 0, .091, 0, Math.sin(a) * .88, -.093, Math.cos(a) * .88, .012);
        if (i % 3 === 1) {
          const r = .44 + .21 * Math.sin(i * 4);
          mesh(group, 'small', tint('#c1e8cf'), Math.sin(a) * r, .107 - r * .19, Math.cos(a) * r, .034, .022, .034);
        }
      }
      break;
    case 'axe':
      stem(0, 0, -.09, 0, 0, .98, .021);
      mesh(group, 'blade', tint('#a0b0b2'), 0, -.049, .915, .061, .18, .21);
      mesh(group, 'blade', tint('#d2dbdf'), 0, -.14, .915, .031, .044, .23);
      break;
    case 'spark':
      mesh(group, 'small', materials.light, 0, 0, 0, .034);
      group.add(new THREE.Sprite(materials.glow));
      break;
    case 'heart': {
      const red = tint('#f67489');
      for (const side of [-1, 1]) {
        mesh(group, 'oval', red, .031 * side, 0, 0, .052, .093, .029).rotation.z = -.66 * side;
      }
      break;
    }
  }
  return group;
}

export function createProps(parts, rig) {
  const props = new Map();
  const petal = new THREE.MeshStandardMaterial({ color: 0xf5acbe });
  const blownFlower = petal.clone();
  const memento = new THREE.MeshBasicMaterial();
  const beads = [];
  const stalk = new THREE.Group();
  stalk.name = 'umbrella-stalk';
  rig.root.add(stalk);
  const stem = Array.from({ length: 3 }, () => parts.mesh(stalk, 'stalk', parts.tint('#779139')));
  const grip = new THREE.Vector3();
  const palm = new THREE.Vector3();
  const sharedTilt = new THREE.Quaternion();
  function holdUmbrella(x, y, z) {
    const top = props.get('umbrella').position;
    grip.set(x, y, z).applyQuaternion(rig.body.quaternion).add(rig.body.position);
    // 柄を顔の外側から葉の裏へ曲げる。歩行で手が傾いても握った位置を保つ。
    stalk.visible = true;
    span(stem[0], grip.x, grip.y, grip.z, .54, .91, .05, .022);
    span(stem[1], .54, .91, .05, .39, 1.14, -.09, .021);
    span(stem[2], .39, 1.14, -.09, top.x, top.y, top.z, .019);
  }
  const target = new THREE.Vector3();
  const flower = new THREE.Vector3();
  const local = (x, y, z) => rig.root.worldToLocal(target.set(x, y, z));
  // 小物は最初に登場したときだけ作り、持ち物・行動が終われば消す。
  function show(key, x, y, z, slot = key, material = petal) {
    if (!props.has(slot)) {
      const item = propGroup(parts, key, material);
      item.name = 'prop-' + slot;
      rig.root.add(item);
      props.set(slot, item);
    }
    const prop = props.get(slot);
    prop.visible = true;
    prop.position.set(x, y, z);
    return prop;
  }
  function spark(slot, x, y, z, size) {
    const sphere = show('spark', x, y, z, slot);
    sphere.scale.setScalar(size);
    sphere.children[1].scale.setScalar(.52);
  }
  // 追いつくまでは庭の中を飛び、最後の一歩に合わせて手の中へ降りる。
  // 宝物と同じ種類の葉でも、手持ちの品とは別の一枚を使う。
  function flyingLeaf(state, fraction, occupied) {
    const { outing, resident, reduced, view } = state;
    const { from, to, color, arrived, willCatch } = outing;
    const { x, z, size, figure } = resident;
    const dx = Math.sign(to.x - from.x), dz = Math.sign(to.y - from.y);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const along = (x - from.x - .5) * dx + (z - from.y - .5) * dz;
    const elapsed = arrived == null ? 0 : view.tick - arrived + fraction;
    const escape = willCatch ? 0 : reduced ? Number(arrived != null) : elapsed / LOOK_AROUND_TICKS;
    const ahead = Math.min(distance + .54 * size, along + .99 * size) + 4.2 * escape;
    const phase = reduced ? 0 : (outing.age + fraction) * .91;
    const drift = .16 * Math.sin(phase);
    const falling = willCatch && arrived != null;
    const remaining = Math.hypot(figure.position.x - to.x, figure.position.y - to.y);
    const caught = falling ? smoothstep(1 - remaining, 0, 1) : 0;
    if (color) blownFlower.color.set(color);
    const leaf = show(color ? 'flower' : 'leaf', 0, 0, 0, color ? 'wind-flower' : 'wind-leaf', blownFlower);
    leaf.position.copy(local(from.x + .5 + dx * ahead - dz * drift, size * (.78 + .11 * Math.cos(phase) + escape),
      from.y + .5 + dz * ahead + dx * drift));
    const catchPoint = new THREE.Vector3(occupied ? -.35 : 0, .37, .52);
    leaf.position.lerp(catchPoint.clone().applyQuaternion(rig.body.quaternion).add(rig.body.position), caught);
    leaf.rotation.z = .85 * Math.sin(phase) * (1 - caught);
    leaf.scale.setScalar(reduced ? 1 : 1 - smoothstep(escape, .46, .97));
    if (!falling) return;
    const grips = {};
    for (const side of occupied ? [-1] : [-1, 1]) {
      grips[side] = { x: catchPoint.x + (occupied ? 0 : .104 * side), y: catchPoint.y - .02,
        z: catchPoint.z - .027, weight: caught };
    }
    return grips;
  }

  // 世界では次の一歩を踏み出した tick で転倒が終わる。画面ではその一歩の間、
  // 同じ実を地面に残し、かがんだ両手が届いてから持ち上げる。
  let lastRoll;
  function rollingFruit(state, frame, fruit, fraction) {
    const { resident, outing, view, reduced } = state;
    const { figure, size } = resident;
    const c = view.character;
    const dropping = outing?.kind === 'roll';
    const roll = dropping ? outing : lastRoll;
    const catching = roll && !reduced && state.moving && c.x === roll.to.x && c.y === roll.to.y
      && c.previousX === roll.from.x && c.previousY === roll.from.y;
    if (!frame.camera.isOrthographicCamera) lastRoll = dropping || catching ? roll : undefined;
    if (!dropping && !catching) return;
    const { from, to } = roll;
    const advance = dropping ? 0 : 1 - Math.hypot(figure.position.x - to.x, figure.position.y - to.y);
    const release = reduced ? 1 : smoothstep(view.tick - roll.since + fraction, .7, 5);
    const lift = smoothstep(advance, .55, 1);
    const reach = smoothstep(advance, .1, .58);
    const dx = to.x - from.x, dz = to.y - from.y;
    const ground = local(to.x + .5 + dx * .43 * size, .102 * size, to.y + .5 + dz * .43 * size);
    fruit.position.lerp(ground, release * (1 - lift));
    fruit.rotation.z = (1 - lift) * release * Math.PI * 2;
    const point = fruit.getWorldPosition(new THREE.Vector3());
    resident.rollingFruit = point.clone();
    rig.body.worldToLocal(point);
    const grips = {};
    for (const side of [-1, 1]) {
      grips[side] = { x: point.x + side * .104, y: point.y - .01, z: point.z - .027,
        weight: 1 - smoothstep(release, 0, .4) + reach };
    }
    return { grips, stoop: reach * (1 - lift) };
  }

  function update(state, frame) {
    const { view, resident, time, reduced, outing, gesture, amount, eating, umbrella, sharing, company, asleep } = state;
    const { social, character: c, actor } = view;
    const { figure, size, x, z } = resident;
    const { action, actionTicks } = c;
    const { root, body } = rig;
    const fraction = reduced ? 0 : frame.fraction ?? 0;
    const progress = actionTicks + fraction;
    resident.rollingFruit = null;
    if (c.carrying !== 'fruit' && !frame.camera.isOrthographicCamera) lastRoll = undefined;
    for (const object of props.values()) object.visible = false;
    stalk.visible = false;
    if (actor.travellingSeed) show('tuft', 0, body.position.y + rig.head.position.y + rig.head.scale.y - 1, 0);
    if (state.birth) {
      if (state.cheer > 0) {
        const heart = show('heart', 0, 1.12 + body.position.y + state.birth.progress * .22, .035, 'welcome');
        heart.scale.setScalar(state.cheer * 1.24);
        heart.rotation.y = -root.rotation.y;
      }
      return null;
    }
    if (asleep) {
      if (state.pillow && amount > 0 && c.light > 0) {
        const p = state.pillow;
        spark('habit', p.x, p.y + .12, p.z, amount * c.light / 100);
      }
      return null;
    }
    const color = actor.personality.flowerVisits?.at(-1)?.color;
    const strength = actor.personality.flowerGlow;
    if (color && strength && !eating && !['chop', 'nestWork', 'build', 'gather'].includes(action)) {
      memento.color.set(color);
      for (const side of [-1, 1]) {
        const t = time * 1.6 + side * 1.7;
        const memory = show('petal', side * (.31 + .05 * Math.sin(t)), 1.03 + .077 * Math.cos(t), .03,
          'memory' + side, memento);
        memory.rotation.z = side * .9;
        memory.scale.setScalar(.62 * Math.sqrt(strength));
      }
      if (currentVisit(view)?.visits > 1) show('flower', 0, 1.16, .03, 'reunion', memento).scale.setScalar(.82);
    }

    if (umbrella) {
      const leaf = show('umbrella', 0, 1.33, -.19);
      leaf.rotation.set(-.24, 0, 0);
      leaf.scale.set(.675, 1, .65).multiplyScalar(umbrella.opening ?? 1);
      if (umbrella.depth) {
        const share = 1 - smoothstep(umbrella.split, 0, 1);
        leaf.position.lerp(local(umbrella.x, umbrella.y, umbrella.z), share);
        leaf.quaternion.slerp(sharedTilt.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, umbrella.yaw - root.rotation.y), share);
        leaf.scale.lerp(target.set(umbrella.radius / size, 1, umbrella.depth / size), share);
      }
      leaf.position.y += .017 * Math.sin(time * 3);
    }
    if (state.petting || state.expression === 'shy' || company?.kind === 'reunion') {
      show('heart', .386, 1.078 + .05 * Math.sin(time * 2), .142).rotation.y = time ? Math.sin(time * 3) : 0;
    }
    if (company?.kind === 'festival' && company.joy || company?.kind === 'wave') {
      for (let i = 0; i < 5; i++) {
        const phase = reduced ? i / 5 : (time + i * .4) % 2 / 2;
        spark(i, Math.sin(i * 2.39 + phase) * phase, .97 + phase, Math.cos(i * 2.39) * phase, 1.4 - phase);
      }
    }
    if (social.task?.kind === 'play' && social.task.previous && social.task.target) {
      const { previous, target } = social.task;
      const t = reduced ? 1 : smoothstep(view.tick - c.lastDecisionTick + fraction, 0, 1.5);
      const p = local(lerp(previous.x, target.x, t) + .5, .2 + .31 * Math.sin(t * Math.PI),
        lerp(previous.y, target.y, t) + .5);
      spark('play', p.x, p.y, p.z, 1.6);
    } else if (social.task?.kind === 'invite' || social.response?.kind === 'invite') {
      spark('play', .64 * Math.sin(time * 2), .19 + Math.abs(Math.sin(time * 2.4)) * .22, .52, 1.6);
    }
    if (sharing) {
      const tip = flowerTip(sharing.flower);
      target.set(tip.x - x, tip.y - root.position.y, tip.z - z)
        .applyAxisAngle(THREE.Object3D.DEFAULT_UP, -root.rotation.y).divideScalar(size);
      for (let i = 0; i < 3; i++) {
        const t = reduced ? (i + 1) / 4 : (progress / 8 + i / 3) % 1;
        flower.set(.082 * Math.sin(root.rotation.y), .376, .556).lerp(target, t);
        spark('gift' + i, flower.x, flower.y + .066 * Math.sin(t * Math.PI), flower.z, .42 - t * .26);
      }
    }
    if (figure.familySunbath) spark('habit', 0, state.sunbathY, .42 + .09 * state.sunbath, 1.45 * c.light / 100);
    else if (amount > 0 && c.light > 0) spark('habit', 0, .35 + amount * .07, .515, amount * c.light / 100);
    if (!state.moving && c.action === 'chop' && c.cutTarget && !c.path.length && !c.carrying) {
      const reach = Math.hypot(c.cutTarget.x - c.x, c.cutTarget.y - c.y) / size - .46;
      const swing = reduced ? 0 : .5 - .5 * Math.cos(progress * Math.PI / 6);
      const axe = show('axe', 0, .31, .466);
      axe.scale.z = reach;
      axe.rotation.x = swing * 1.17 - .96;
      return axe.position;
    }

    const treasure = heldTreasure(view);
    const grips = outing?.kind === 'wind' && flyingLeaf(state, fraction, !!treasure);
    const gift = social.packed && social.decoration?.color;
    const kind = treasure?.kind ?? (gift ? 'flower' : social.seed ? 'seed' : social.fruit ? 'fruit' : c.carrying);
    if (!kind) return grips ? { grips } : null;
    if (kind === 'flower' || kind === 'petal') petal.color.set(gift || treasure?.color || '#f5acbe');
    let lift = eating ? .25 : treasure && view.treasures.viewing ? .093 : 0;
    if (gesture === 'fruit') {
      const bite = reduced ? 0 : smoothstep(state.age, GESTURE_TICKS - 2, GESTURE_TICKS);
      lift = lerp(.138 * amount, lift, bite);
    }
    if (eating) lift *= state.mealLift ?? 1;
    const lower = action === 'build' || action === 'lightFire' || !state.moving && (action === 'storeFruit' || social.task?.kind === 'plant')
      ? Math.min(.23, .23 * progress / (action === 'build' ? 24 : 10)) : 0;
    const hand = show(kind, 0, body.position.y + .296 + lift - lower, .53 + .04 * lift);
    hand.rotation.set(0, 0, 0);
    if (c.carrying === 'fruit') {
      const rolling = rollingFruit(state, frame, hand, fraction);
      if (rolling) return rolling;
    }
    // 最後の一歩で材料を脇から正面へ運び、反対の手を添える。宝物は挨拶中も持ち替えない。
    const material = c.carrying === kind && (kind === 'leaf' || kind === 'twig');
    const transfer = material && action !== 'walk' ? state.moving
      ? smoothstep(1 - Math.hypot(figure.position.x - c.x, figure.position.y - c.y), 0, 1) : 1 : 0;
    if (material && transfer < 1 || treasure && !view.treasures.viewing) {
      // 右へ向くと持ち手が体の奥に回るので、肩から材料までを一緒に前へ差し出す。
      const reach = material ? smoothstep(Math.sin(root.rotation.y), .4, 1) : 0;
      palm.set(.51, .33, .21);
      hand.position.copy(palm);
      if (material) hand.position.x += .066;
      hand.position.y += material ? .114 : kind === 'stone' ? .106 : .073;
      if (reach) {
        palm.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -1.12 * reach);
        hand.position.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -1.12 * reach);
      }
      hand.position.applyQuaternion(body.quaternion).add(body.position);
      hand.quaternion.copy(body.quaternion);
      if (material) {
        hand.rotateY(-.68 - .81 * reach);
        hand.rotateZ(kind === 'leaf' ? .46 : .78);
        if (transfer) {
          hand.position.lerp(target.set(0, .296 - lower + body.position.y, .53), transfer);
          hand.quaternion.slerp(upright, transfer);
          palm.lerp(target.set(.104, .286 - lower, .503), transfer);
          return { palm, reach: lerp(reach, .5, transfer),
            grips: { '-1': { x: -.104, y: .286 - lower, z: .503, weight: transfer } } };
        }
      }
      return { palm, reach, grips };
    }
    treasure?.beads?.forEach(({ color }, i, all) => {
      beads[i] ??= new THREE.MeshStandardMaterial({ roughness: .36 });
      beads[i].color.set(color);
      const side = i - (all.length - 1) / 2;
      show('bead', hand.position.x + .066 * side, hand.position.y - .092 + Math.abs(side) * .016,
        hand.position.z + .094, 'bead' + i, beads[i]);
    });
    return hand.position;
  }
  function dispose() {
    for (const material of [petal, blownFlower, memento, ...beads]) material.dispose();
  }
  return { update, holdUmbrella, dispose };
}
