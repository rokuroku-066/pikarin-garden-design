import * as THREE from '../../vendor/three.module.js';
import { actorView } from '../../simulation/actors.js';
import { watchingBird } from '../../simulation/birds.js';
import { seasonInfo } from '../../simulation/time.js';
import { friendScene } from '../../simulation/friends.js';
import { NEST_WORK_TICKS } from '../../simulation/nest-furnishing.js';
import { watchingFamilyHabit } from '../../character/family-habits.js';
import { lightSharingPose } from '../../character/flower-light.js';
import { BITE_TICKS, mealPose } from '../../character/meal-pose.js';
import { emotion, GESTURE_TICKS } from '../../character/personality.js';
import { pettingPose } from '../../character/petting.js';
import { shelterPose } from '../../character/shelter-pose.js';
import { characterScene, leafUmbrellas } from '../outings.js';
import { pillowContact } from './homes.js';
import { createPikarin, modelParts, span } from './pikarin-model.js';
import { createProps } from './pikarin-props.js';

// 正面から真後ろへは右手の荷物が見える側を通って振り向く。
const directions = { front: 0, back: -Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const bends = { snag: -.24, scratch: .127, peek: .09 };
const work = new Set(['gather', 'build', 'nestWork', 'relocate', 'storeFruit', 'stockForage', 'retrieveFruit']);
const turn = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const { lerp, smoothstep } = THREE.MathUtils;

// 両手の実に口を寄せてかじり、顔を戻してからもう一度もぐもぐする。
function bitePose(progress) {
  for (const tick of BITE_TICKS) {
    const age = progress - tick;
    if (age >= -1.5 && age < 5) return {
      reach: smoothstep(age, -1.5, 0) * (1 - smoothstep(age, .5, 2)),
      closed: age >= 0 && age < 1.5 || age >= 3.5,
    };
  }
}

function posture(frame, resident, umbrella) {
  const { world, residents, time, reduced, layout, fraction = 0 } = frame;
  const { actor, figure, x, z } = resident;
  const view = actorView(world, actor);
  const { character: c, personality, social } = actor;
  const birth = frame.birth;
  if (!figure.pose?.moving && birth?.adults.includes(resident)) {
    const { target, gathering, progress } = birth;
    const yaw = Math.atan2(target.x - x, target.z - z);
    const cheer = gathering ? 0 : THREE.MathUtils.smoothstep(progress, 0, .19)
      * (1 - THREE.MathUtils.smoothstep(progress, .36, .68));
    const expression = gathering ? 'gaze' : progress < .09 ? 'surprise' : cheer > .22 ? 'grin' : null;
    return { resident, view, time, reduced, birth, cheer, expression, yaw };
  }
  const moving = !!figure.pose?.moving;
  const company = friendScene(view, actor.id);
  const asleep = !moving && (c.action === 'sleep' || company?.rest);
  const eating = !moving && c.action === 'eat';
  const sharing = !moving && lightSharingPose(view);
  const shelter = !moving && shelterPose(view);
  const petting = !moving && pettingPose(view, reduced);
  const gesture = !moving && personality.gesture?.kind;
  const bite = eating && !reduced && c.carrying === 'fruit' && gesture !== 'fruit'
    && bitePose(c.actionTicks + fraction);
  const age = gesture ? world.tick - personality.gesture.tick + fraction : 0;
  const amount = !gesture ? 0 : reduced ? 1 : Math.abs(Math.sin(Math.PI * (personality.gesture.double ? 2 : 1)
    * age / GESTURE_TICKS));
  const outing = characterScene(view, figure, company, { habit: gesture, interaction: social.response?.kind,
    moving, visualTime: time * 1000 });
  const parent = !moving && c.action === 'explore' && !c.path.length && !c.carrying && !actor.travellingSeed
    && !social.task && !social.response && !social.packed && !social.fruit && !social.seed
    && !view.treasures?.carrying && !view.treasures?.viewing && !outing && !company
    && watchingFamilyHabit(world, actor);
  const flowerPartner = layout.sharedFlower?.partnerId;
  const companion = actor === parent?.child ? parent.parent.id : figure.approach?.partnerId
    ?? (figure.focused ? flowerPartner : actor.id === flowerPartner && frame.focus?.id);
  const partner = companion && residents.find(r => r.actor.id === companion);
  const cheering = figure.approach?.lift;
  const sunbath = figure.familySunbath && (reduced ? 1 : figure.familySunbath.lift);
  const guest = !moving && outing?.arrived != null && outing.kind === world.outings.guest?.kind && frame.guest;
  let expression = emotion(view);
  if (asleep || gesture === 'bow' && amount > .5) expression = 'sleep';
  else if (petting?.smile || figure.wave || cheering || outing?.kind === 'stretch') expression = 'grin';
  else if (company?.joy || outing?.again || outing?.caught || outing?.kind === 'sway') expression = 'joy';
  else if (figure.familySunbath) expression = sunbath > .5 ? 'grin' : 'gaze';
  else if (bite?.closed) expression = 'chew';
  else if (outing?.kind === 'yawn') expression = 'yawn';
  else if (outing?.kind === 'hum') expression = 'hum';
  else if (outing?.kind === 'roll' || outing?.kind === 'sky') expression = 'surprise';
  else if (['slip', 'snag'].includes(outing?.kind)) expression = outing.age >= 5 ? 'shy' : 'surprise';
  else if (gesture === 'fruit' || actor === parent?.child || outing?.kind === 'peek') expression = 'gaze';

  const basking = !moving && c.action === 'sunbathe' && !expression && !gesture && !outing && !company
    && !social.response && !social.fruit && !social.packed && !social.seed && !c.carrying && !view.treasures?.carrying;
  if (basking) expression = 'grin';

  const glance = c.inspectKind === 'flower' && c.action === 'inspect' && world.flowers.find(f => f.id === c.inspectFlowerId);
  const subject = sharing?.flower || glance || resident.fruitTree || (c.action === 'chop' && c.cutTarget)
    || (c.action === 'gather' && c.gatherTarget) || shelter?.target
    || (c.action === 'lightFire' && c.fireTarget) || (resident.seated && world.campfire);
  const shaking = shelter?.kind === 'shake' || c.action === 'shake';
  const freeToTurn = shelter?.kind === 'rest' || shaking || c.action === 'sunbathe' || c.action === 'explore'
    || (c.action === 'rest' && c.actionTicks > 0) || (c.action === 'gather' && !c.gatherSource);
  const facing = moving ? figure.pose.facing : outing?.facing || shelter?.facing || mealPose(view)?.facing || c.facing;
  let yaw = directions[facing] ?? 0;
  if (!moving) {
    if (petting || figure.wave || figure.familySunbath || cheering || asleep || basking || view.treasures?.viewing) yaw = 0;
    else if (guest) yaw = Math.atan2(guest.x - x, guest.z - z);
    else if (partner) yaw = Math.atan2(partner.x - x, partner.z - z);
    else if (subject && (resident.fruitTree || subject.x !== c.x || subject.y !== c.y)) {
      yaw = Math.atan2(subject.x + .5 - x, subject.y + .5 - z);
    }
    else if (social.response && !c.carrying) yaw = 0;
    else if (freeToTurn && facing === 'back' && !c.path.length && !outing?.facing && !company && !watchingBird(view)) {
      // 最後の一歩の向きだけが残るときは庭の内側へ。宝物があれば右手を手前に出す。
      yaw = view.treasures?.carrying || c.x >= world.width / 2 ? -Math.PI / 4 : Math.PI / 4;
    }
  }
  if (shaking) yaw += Math.sin(time * 14) * .36;
  return { resident, view, time, reduced, moving, asleep, eating, bite, sharing, petting, gesture, amount, age, company,
    guest, sunbath, sunbathY: figure.familySunbath ? .32 + .14 * sunbath : undefined,
    expression: resident.seated ? null : expression, yaw, outing, umbrella, shaking, basking,
    inspecting: c.action === 'inspect' || !!sharing || shelter?.kind === 'look' || c.action === 'lightFire' };
}

// 最後の一歩が終わる時刻は、仲間をよけた距離でも変わる。実際の直前の姿勢から腰を下ろす。
function settlePose(rig, frame, state, delta) {
  if (frame.camera.isOrthographicCamera) return;
  const pose = state.asleep ? 'sleep' : state.resident.seated ? 'sit' : state.eating ? 'eat'
    : !state.moving && state.resident.actor.character.action === 'nestWork' ? 'nestWork' : null;
  const now = frame.world.tick + (frame.fraction ?? 0);
  if (frame.reduced || delta < 0 || delta > .3 || !pose) rig.transition = null;
  else if (pose !== rig.pose && delta > 0) {
    const parts = [rig.body, rig.head, ...rig.limbs.flatMap(l => [l.arm, l.foot])];
    rig.transition = { start: now, from: new Map(parts.map(p => [p, {
      position: p.position.clone(), scale: p.scale.clone(), quaternion: p.quaternion.clone(),
    }])) };
  }
  rig.pose = pose;
  if (!rig.transition) return;
  // 最後の一歩に時間がかかったときも、かじる瞬間には実を口元まで運ぶ。
  const progress = Math.max(smoothstep(now - rig.transition.start, 0, 1.5), state.bite?.reach ?? 0);
  if (progress >= 1) {
    rig.transition = null;
    return;
  }
  if (state.eating) state.mealLift = progress;
  return part => {
    const from = rig.transition.from.get(part);
    part.position.lerp(from.position, 1 - progress);
    part.scale.lerp(from.scale, 1 - progress);
    part.quaternion.slerp(from.quaternion, 1 - progress);
  };
}

// 最後の一歩に続けて足を前に振り出す。尻もちの衝撃が収まってから、前傾して立ち直る。
function slipPose(age) {
  const seat = smoothstep(age, 1.4, 2.65) * (1 - smoothstep(age, 5.4, 7.7));
  const impact = smoothstep(age, 2.1, 2.65) * (1 - smoothstep(age, 2.65, 3.42));
  const spread = smoothstep(age, 1, 1.9) * (1 - smoothstep(age, 1.9, 3.12));
  const kick = smoothstep(age, 1.15, 2.32) * (1 - smoothstep(age, 2.32, 3.8));
  const rise = smoothstep(age, 4.85, 6.13) * (1 - smoothstep(age, 6.13, 7.82));
  return { seat, impact, spread, kick, rise };
}

// 一歩の途中の位相を補間位置から求め、速さを変えても足の運びを移動に追従させる。
function animate(rig, frame, state) {
  const { body, root, head } = rig;
  const { resident, time, reduced, moving, asleep, petting, gesture, amount, expression, outing,
    sharing, shaking, inspecting, birth, cheer } = state;
  const { x, z, actor, figure, size, seated } = resident;
  const c = actor.character;
  const distance = Math.hypot(frame.camera.position.x - x, frame.camera.position.z - z);
  const near = !frame.camera.isOrthographicCamera && distance < 9;
  const delta = time - rig.lastTime;
  const blend = settlePose(rig, frame, state, delta);
  const fraction = frame.fraction ?? 0;
  const turning = delta > 0 && delta < .3 && !reduced;
  // 全景写真と停止時の再描画は補間の履歴を進めない。
  if (!frame.camera.isOrthographicCamera && (delta !== 0 || rig.tick !== frame.world.tick)) {
    // 真後ろへ振り向いても、最初のコマで腕や持ち物を大きく振り回さない。
    const angle = turn(state.yaw - rig.heading);
    const change = turning ? angle * (1 - Math.exp(-delta * 18)) : angle;
    rig.heading += turning ? THREE.MathUtils.clamp(change, -10 * delta, 10 * delta) : change;
    rig.lastTime = time;
    rig.tick = frame.world.tick;
  }
  // 入口の縁に差しかかったところから敷き葉の高さまで緩やかに上げる。
  const bed = frame.world.nests.find(n => n.leaves > 0 && Math.abs(n.x + .5 - x) < 1 && Math.abs(n.y + .5 - z) < 1);
  const bedding = bed ? 1 - THREE.MathUtils.smoothstep(Math.hypot(bed.x + .5 - x, bed.y + .5 - z), .45, 1) : 0;
  root.position.set(x, .06 * bedding, z);
  root.rotation.y = frame.camera.isOrthographicCamera ? state.yaw : rig.heading;
  root.scale.setScalar(size);
  const phase = time * 2.35 + actor.id;
  const breath = reduced ? 0 : Math.sin(phase * (asleep ? .8 : 1));
  const forward = ['left', 'back'].includes(figure.pose?.facing) ? -1 : 1;
  const step = moving ? figure.pose.extraWalk ?? (figure.pose.x + figure.pose.y) * forward : 0;
  const slide = moving ? Math.cos(step * Math.PI * 2) : 0;
  const hop = reduced ? 0 : (figure.approach?.bounce ?? 0) / 40;
  const bounce = hop + Math.abs(Math.sin(step * Math.PI * 2)) * .038;
  const duration = c.action === 'nestWork' ? NEST_WORK_TICKS : c.action === 'build' ? 24 : 12;
  const lean = !moving && work.has(c.action) ? Math.sin(Math.min(1, (c.actionTicks + fraction) / duration) * Math.PI) : 0;
  const stretch = !reduced && outing ? Math.sin(Math.min(1, ((outing.age ?? 0) + 1 + fraction) / 10) * Math.PI) : 0;
  const bow = gesture === 'bow' ? amount : 0;
  const lift = outing?.kind === 'stretch' ? stretch : 0;
  const slip = !moving && outing?.kind === 'slip' && slipPose(reduced ? 4 : outing.age + fraction);
  const blinkAt = (time + actor.id * .66) % 4.72;
  const nod = expression !== 'sleepy' ? 0 : reduced ? 1 :
    smoothstep(blinkAt, 1.1, 3.1) * (1 - smoothstep(blinkAt, 3.1, 4.42));
  const jump = reduced || seated ? 0 : cheer ? .085 * cheer * Math.max(0, Math.sin(phase * 2.2))
    : expression === 'joy' && !moving ? .065 * Math.max(0, Math.sin(phase * 2.2)) : 0;
  body.position.set(0, bounce + jump, 0);
  body.rotation.z = shaking ? Math.sin(time * 14) * .13 : outing?.kind === 'sway' ? Math.sin(phase) * .138 :
    (bends[outing?.kind] ?? 0) * stretch + slide * .063;
  blend?.(body);
  const radius = (asleep ? .332 : seated ? .402 : .445) + breath * .007 + lift * .053 - (bow + lean) * .045;
  head.scale.set(.447, radius, asleep ? .472 : .441);
  head.position.set(0, radius + (asleep ? -.04 : seated ? -.01 : .102), seated ? -.038 : (bow + lean) * .058);
  const lookDown = !moving && inspecting;
  const picking = !moving && !!resident.fruitTree;
  const sunward = !moving && (c.action === 'sunbathe' || outing?.kind === 'sky' || picking);
  head.rotation.x = asleep ? -.09 : seated ? -.236 + breath * .018
    : sunward ? -.41 : (lookDown ? .08 : -.201) + (bow + lean) * .48 + breath * .022;
  if (outing?.kind === 'peek') head.rotation.x += .66 * stretch;
  if (state.guest) {
    const target = state.guest;
    head.rotation.x = THREE.MathUtils.clamp(Math.atan2(head.position.y * size + root.position.y - target.eyeY,
      Math.hypot(target.x - x, target.z - z)), -.32, .5);
  }
  head.rotation.y = state.guest ? 0 : -(sharing ? .125 : .28) * Math.sin(root.rotation.y);
  if (state.bite?.reach) {
    head.rotation.x = lerp(head.rotation.x, .05, state.bite.reach);
    head.rotation.y *= 1 - state.bite.reach;
  }
  head.rotation.z = asleep ? .077 : petting ? -.098 * petting.lift : lookDown ? .075 : 0;
  if (expression === 'proud') head.rotation.x -= .105;
  if (nod) {
    head.rotation.x += .23 * nod;
    head.rotation.z += .095 * nod;
  }
  if (slip) {
    const { seat, spread, impact, rise } = slip;
    head.scale.y -= .027 * seat + .042 * impact;
    head.position.y = head.scale.y + .102 - .11 * seat;
    head.position.z = -.044 * seat + .078 * rise;
    head.rotation.x += -.18 * seat - .12 * spread + .41 * rise;
    head.rotation.z += .105 * spread - .08 * seat;
  }
  if (birth) {
    // 喜んで顔を上げ、手を下ろしたら小さな子をのぞき込む。
    head.rotation.x = .14 - .37 * cheer + breath * .026;
    head.rotation.y = -.48 * Math.sin(root.rotation.y);
    head.rotation.z = .08 * Math.sin(root.rotation.y);
  }
  const light = (1 - frame.day) * c.light / 100;
  const exhale = near && !reduced && seasonInfo(frame.world).key === 'winter'
    ? ((phase * (asleep ? .8 : 1) + Math.PI * 1.5) % (2 * Math.PI)) / 2.7 : 0;
  if (asleep && gesture === 'pillow') {
    const top = pillowContact(state.view.nest, x, size);
    if (top) state.pillow = root.worldToLocal(top);
  }
  const held = rig.props.update(state, frame);
  if (held?.stoop) {
    head.position.y -= .05 * held.stoop;
    head.rotation.x += .5 * held.stoop;
  }
  blend?.(head);
  for (const { arm, foot, contact, side } of rig.limbs) {
    const swing = side * slide;
    // 踏み込んだ半周期は体の移動量だけ足を引く。浮かせた片足を先へ送る。
    const cycle = THREE.MathUtils.euclideanModulo(step + (side > 0 ? .5 : 0), 1);
    const stride = cycle < .5 ? .25 - cycle : .5 * THREE.MathUtils.smoothstep(cycle, .5, 1) - .25;
    const up = moving && cycle > .5 ? Math.sin((cycle - .5) * Math.PI * 2) : 0;
    if (slip) {
      const { seat, kick } = slip;
      foot.scale.set(.112, .12, .139 + .032 * seat);
      foot.position.set((.134 + .049 * seat) * side, .107 + .019 * seat + .13 * kick, .056 + .33 * seat + .062 * kick);
      foot.rotation.x = -.38 * seat - .49 * kick;
    } else if (seated) {
      // 腰は地面に据えたまま、短い足を前に投げ出してつま先を上げる。
      foot.scale.set(.112, .11, .174);
      foot.position.set(.17 * side, .111, .398);
      foot.rotation.x = -.35;
    } else {
      foot.scale.set(.112, .12, asleep ? .152 : .139);
      foot.position.set(.134 * side, .107 + up * .118 + jump + hop, asleep ? -.35 : .056 + (moving ? stride / size : 0));
      foot.rotation.x = asleep ? -.26 : -up * .53;
    }
    blend?.(foot);
    contact.position.set(foot.position.x, .038, foot.position.z);
    contact.scale.set(.494, .51, 1).multiplyScalar(1 - up * .31 - (slip ? .5 * slip.kick : 0));
    let ax = .336, ay = .416, az = .065;
    let tx = .459, ty = .288, tz = .094 + swing * .127;
    const wave = figure.wave && (held?.palm ? side < 0 : figure.wave.right === (side > 0)) ? figure.wave.lift : 0;
    const greet = figure.approach?.lift || wave;
    const high = lift || (reduced && greet ? 1 : greet) || (outing?.kind === 'scratch' && side === 1 ? stretch : 0);
    if (birth?.gathering) {
      ax = .27; ay = .38; az = .25;
      tx = .182 - .067 * birth.progress;
      ty = .316 + .068 * birth.progress;
      tz = .514;
      // 両手の間から光を送る。親の回転と寝床の敷き葉の高さを含める。
      if (side === 1) birth.hands.push(body.localToWorld(new THREE.Vector3(0, ty + .036, tz + .052)));
    } else if (birth) {
      ax = .31; az = .21; ay += .17 * cheer;
      tx = .246 + .22 * cheer;
      ty = .303 + .49 * cheer;
      tz = .415 - .215 * cheer;
    } else if (asleep) {
      ax = .296; ay = .173; az = .233;
      tx = .157; ty = .154; tz = .409;
      if (state.pillow && side === Math.sign(state.pillow.x)) {
        const reach = reduced ? 1 : smoothstep(Math.min(state.age, GESTURE_TICKS - state.age), 0, 1.5);
        tx = lerp(tx, Math.abs(state.pillow.x), reach);
        ty = lerp(ty, state.pillow.y + .024 + .15 * (1 - amount), reach);
        tz = lerp(tz, state.pillow.z, reach);
      }
    } else if (state.umbrella && side === 1) {
      tx = .51; ty = .44; tz = .21;
      rig.props.holdUmbrella(tx, ty, tz);
    } else if (slip) {
      const { seat, spread, rise } = slip;
      ay += .13 * spread - .142 * seat;
      az -= .12 * seat;
      tx += .143 * spread;
      ty += .31 * spread - .202 * seat;
      tz += .19 * spread - .233 * seat + .19 * rise;
    } else if (held?.palm && side === 1) {
      ax -= .18 * held.reach;
      az += .24 * held.reach;
      tx = held.palm.x; ty = held.palm.y; tz = held.palm.z;
    } else if (sharing && side === Math.sign(Math.sin(root.rotation.y))) {
      ax = .208; ay = .384; az = .309;
      tx = .119; ty = .375; tz = .533;
    } else if (figure.familySunbath) {
      ax = .272; az = .239;
      tx = .364 - .273 * state.sunbath;
      ty = state.sunbathY - .01;
      tz = .393 + .09 * state.sunbath;
    } else if (held && !held.palm && !held.grips && !wave) {
      ax = .272; az = .239;
      tx = .104 + (held?.x ?? 0) * side;
      ty = (held?.y ?? .35) - bounce - jump - .01;
      tz = (held?.z ?? .51) - .027;
    } else if (petting || outing?.kind === 'yawn') {
      const reach = petting?.lift ?? stretch;
      az += .235 * reach;
      tx -= .157 * reach;
      ty += .218 * reach;
      tz += .322 * reach;
    } else if (high) {
      ay += .191 * high;
      tx += .022 * high;
      ty += .45 * high;
      tz += .082 * high;
    } else if (state.basking) {
      const spread = reduced ? 1 : THREE.MathUtils.smoothstep(c.actionTicks, 0, 4);
      ay += .078 * spread;
      tx += .097 * spread;
      ty += (.32 + .035 * breath) * spread;
      tz += .097 * spread;
    } else if (seated) {
      // 肩は呼吸に合わせ、手先は腰の斜め後ろで地面すれすれまで垂らす。
      ax = .364; ay = .303 + breath * .007; az = -.069;
      tx = .447; ty = .067; tz = -.267;
    } else if (picking) {
      const reach = reduced ? 1 : Math.sin(Math.PI * Math.min(1, (c.actionTicks + fraction) / 12));
      ax = .28; ay = .43; az = .23;
      // 手前の腕は口元の下で幹を支え、奥の手を枝に向ける。
      const support = side === -Math.sign(Math.sin(root.rotation.y));
      tx = .18; ty = .36 + (support ? .21 : .46) * reach; tz = .59;
    } else if (lean) {
      const reach = c.action === 'nestWork' ? 1 - smoothstep(c.actionTicks + fraction, duration - 2, duration) : 1;
      ax = lerp(ax, .248, reach); az = lerp(az, .19, reach);
      tx = lerp(tx, .278, reach); ty += lean * (c.gatherSource === 'tree' ? .35 : -.143); tz = lerp(tz, .48, reach);
    } else if (moving) {
      tx = .497;
      tz = .026 + swing * .158;
    }
    const grip = held?.grips?.[side];
    if (grip) {
      ax = lerp(ax, .272, grip.weight);
      az = lerp(az, .239, grip.weight);
      tx = lerp(tx, grip.x * side, grip.weight);
      ty = lerp(ty, grip.y, grip.weight);
      tz = lerp(tz, grip.z, grip.weight);
    }
    span(arm, side * ax, ay, az, side * tx, ty, tz, .084, .049);
    if (!state.eating) blend?.(arm);
  }
  const blink = nod > .32 || (slip && slip.impact > .48) || (!reduced && blinkAt > 4.55);
  rig.face(expression, blink, light, near, exhale, frame, resident);
}

export function createResidents(scene) {
  const parts = modelParts();
  const rigs = new Map();
  function release(rig) {
    rig.props.dispose();
    rig.dispose();
    rigs.delete(rig.actor);
  }
  function update(frame) {
    if (frame.birth) frame.birth.hands.length = 0;
    const umbrellas = leafUmbrellas(frame.world, frame.residents);
    const current = new Set(frame.residents.map(r => r.actor));
    for (const rig of rigs.values()) if (!current.has(rig.actor)) release(rig);
    for (const resident of frame.residents) {
      const { actor, x, z } = resident;
      let rig = rigs.get(actor);
      const visible = frame.camera.isOrthographicCamera ||
        Math.hypot(frame.center.x - x, frame.center.z - z) <= frame.range + 2;
      if (!visible) {
        if (rig) rig.root.visible = false;
        continue;
      }
      if (!rig) {
        rig = createPikarin(parts, actor);
        rig.actor = actor;
        rig.props = createProps(parts, rig);
        rig.heading = directions[actor.character.facing] ?? 0;
        rig.lastTime = -Infinity;
        rigs.set(actor, rig);
        scene.add(rig.root);
      }
      rig.root.visible = true;
      animate(rig, frame, posture(frame, resident, umbrellas.get(actor.id)));
    }
  }
  function dispose() {
    for (const rig of rigs.values()) release(rig);
    parts.dispose();
  }
  return { update, dispose };
}
