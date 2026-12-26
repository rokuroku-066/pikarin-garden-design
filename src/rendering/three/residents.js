import * as THREE from '../../vendor/three.module.js';
import { actorView } from '../../simulation/actors.js';
import { seasonInfo } from '../../simulation/time.js';
import { friendScene } from '../../simulation/friends.js';
import { watchingFamilyHabit } from '../../character/family-habits.js';
import { lightSharingPose } from '../../character/flower-light.js';
import { mealPose } from '../../character/meal-pose.js';
import { emotion } from '../../character/personality.js';
import { pettingPose } from '../../character/petting.js';
import { shelterPose } from '../../character/shelter-pose.js';
import { characterScene, leafUmbrellas } from '../outings.js';
import { createPikarin, modelParts, span } from './pikarin-model.js';
import { createProps } from './pikarin-props.js';

const directions = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const bends = { slip: .68, snag: -.24, scratch: .127, peek: .09 };
const work = new Set(['gather', 'build', 'nestWork', 'relocate', 'storeFruit', 'stockForage', 'retrieveFruit']);
const turn = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

function posture(frame, resident, umbrella) {
  const { world, residents, time, reduced, layout } = frame;
  const { actor, figure, x, z } = resident;
  const view = actorView(world, actor);
  const { character: c, personality, social } = actor;
  const birth = frame.birth;
  if (birth?.adults.includes(resident)) {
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
  const amount = gesture ? Math.abs(Math.sin(Math.PI * (personality.gesture.double ? 2 : 1)
    * (world.tick - personality.gesture.tick) / 7)) : 0;
  const outing = characterScene(view, figure, company, { habit: gesture, interaction: social.response?.kind,
    moving, visualTime: time * 1000 });
  const parent = !moving && watchingFamilyHabit(world, actor);
  const flowerPartner = layout.sharedFlower?.partnerId;
  const companion = actor === parent?.child ? parent.parent.id : figure.approach?.partnerId
    ?? (figure.focused ? flowerPartner : actor.id === flowerPartner && frame.focus?.id);
  const partner = companion && residents.find(r => r.actor.id === companion);
  const cheering = figure.approach?.lift;
  let expression = emotion(view);
  if (asleep || gesture === 'bow' && amount > .5) expression = 'sleep';
  else if (petting?.smile || figure.wave || cheering || outing?.kind === 'stretch') expression = 'grin';
  else if (company?.joy || outing?.again || outing?.caught || outing?.kind === 'sway') expression = 'joy';
  else if (figure.familySunbath) expression = figure.familySunbath.lift > .5 ? 'grin' : 'gaze';
  else if (eating && Math.floor(time * 3.5) % 2) expression = 'chew';
  else if (outing?.kind === 'yawn') expression = 'sleepy';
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
  const facing = moving ? figure.pose.facing : outing?.facing || shelter?.facing || mealPose(view)?.facing || c.facing;
  let yaw = directions[facing] ?? 0;
  if (!moving) {
    if (petting || figure.wave || figure.familySunbath || cheering || asleep || basking || view.treasures?.viewing) yaw = 0;
    else if (partner) yaw = Math.atan2(partner.x - x, partner.z - z);
    else if (subject && (resident.fruitTree || subject.x !== c.x || subject.y !== c.y)) {
      yaw = Math.atan2(subject.x + .5 - x, subject.y + .5 - z);
    }
    else if (social.response && !c.carrying) yaw = 0;
  }
  const shaking = shelter?.kind === 'shake' || c.action === 'shake';
  if (shaking) yaw += Math.sin(time * 14) * .36;
  return { resident, view, time, reduced, moving, asleep, eating, sharing, petting, gesture, amount, company,
    expression: resident.seated ? null : expression, yaw, outing, umbrella, shaking, basking,
    inspecting: c.action === 'inspect' || !!sharing || shelter?.kind === 'look' || c.action === 'lightFire' };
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
  const settle = delta > 0 && delta < .3 && !reduced ? 1 - Math.exp(-delta * 18) : 1;
  // 全景写真と停止時の再描画は補間の履歴を進めない。
  if (!frame.camera.isOrthographicCamera && (delta !== 0 || rig.tick !== frame.world.tick)) {
    rig.heading += turn(state.yaw - rig.heading) * settle;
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
  const step = moving ? (figure.pose.x + figure.pose.y) * forward : 0;
  const slide = moving ? Math.cos(step * Math.PI * 2) : 0;
  const hop = (figure.approach?.bounce ?? 0) / 40;
  const bounce = hop + Math.abs(Math.sin(step * Math.PI * 2)) * .038;
  const lean = !moving && work.has(c.action) ? Math.sin(Math.min(1, c.actionTicks / (c.action === 'build' ? 24 : 12)) * Math.PI) : 0;
  const stretch = !reduced && outing ? Math.sin(Math.min(1, ((outing.age ?? 0) + 1) / 10) * Math.PI) : 0;
  const bow = gesture === 'bow' ? amount : 0;
  const lift = outing?.kind === 'stretch' ? stretch : 0;
  const tumble = outing?.kind === 'slip' ? .21 * stretch : 0;
  const jump = reduced || seated ? 0 : cheer ? .085 * cheer * Math.max(0, Math.sin(phase * 2.2))
    : expression === 'joy' && !moving ? .065 * Math.max(0, Math.sin(phase * 2.2)) : 0;
  body.position.set(0, bounce + jump, 0);
  body.rotation.z = shaking ? Math.sin(time * 14) * .13 : outing?.kind === 'sway' ? Math.sin(phase) * .138 :
    (bends[outing?.kind] ?? 0) * stretch + slide * .063;
  const radius = (asleep ? .332 : seated ? .402 : .445) + breath * .007 + lift * .053 - (bow + lean) * .045 - tumble;
  head.scale.set(.447, radius, asleep ? .472 : .441);
  head.position.set(0, radius + (asleep ? -.04 : seated ? -.01 : .102), seated ? -.038 : (bow + lean) * .058);
  const lookDown = !moving && inspecting;
  const picking = !moving && !!resident.fruitTree;
  const sunward = !moving && (c.action === 'sunbathe' || outing?.kind === 'sky' || picking);
  head.rotation.x = asleep ? -.09 : seated ? -.236 + breath * .018
    : sunward ? -.41 : (lookDown ? .08 : -.201) + (bow + lean) * .48 + breath * .022;
  head.rotation.y = -(sharing ? .125 : .28) * Math.sin(root.rotation.y);
  head.rotation.z = asleep ? .077 : petting ? -.098 * petting.lift : lookDown ? .075 : 0;
  if (birth) {
    // 喜んで顔を上げ、手を下ろしたら小さな子をのぞき込む。
    head.rotation.x = .14 - .37 * cheer + breath * .026;
    head.rotation.y = -.48 * Math.sin(root.rotation.y);
    head.rotation.z = .08 * Math.sin(root.rotation.y);
  }
  const light = (1 - frame.day) * c.light / 100;
  const exhale = near && !reduced && seasonInfo(frame.world).key === 'winter'
    ? ((phase * (asleep ? .8 : 1) + Math.PI * 1.5) % (2 * Math.PI)) / 2.7 : 0;
  const held = rig.props.update(state);
  for (const { arm, foot, contact, side } of rig.limbs) {
    const swing = side * slide;
    // 踏み込んだ半周期は体の移動量だけ足を引く。浮かせた片足を先へ送る。
    const cycle = THREE.MathUtils.euclideanModulo(step + (side > 0 ? .5 : 0), 1);
    const stride = cycle < .5 ? .25 - cycle : .5 * THREE.MathUtils.smoothstep(cycle, .5, 1) - .25;
    const up = moving && cycle > .5 ? Math.sin((cycle - .5) * Math.PI * 2) : 0;
    if (seated) {
      // 腰は地面に据えたまま、短い足を前に投げ出してつま先を上げる。
      foot.scale.set(.112, .11, .174);
      foot.position.set(.17 * side, .111, .398);
      foot.rotation.x = -.35;
    } else {
      foot.scale.set(.112, .12, asleep ? .152 : .139);
      foot.position.set(.134 * side, .107 + up * .118 + jump + hop, asleep ? -.35 : .056 + (moving ? stride / size : 0));
      foot.rotation.x = asleep ? -.26 : -up * .53;
    }
    contact.position.set(foot.position.x, .038, foot.position.z);
    contact.scale.set(.494, .51, 1).multiplyScalar(1 - up * .31);
    let ax = .336, ay = .416, az = .065;
    let tx = .459, ty = .288, tz = .094 + swing * .127;
    const wave = figure.wave?.right === (side > 0) ? figure.wave.lift : 0;
    const high = lift || figure.approach?.lift || wave || (outing?.kind === 'scratch' && side === 1 ? stretch : 0);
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
      tx = .157; ty = .154 + (side === -1 && gesture === 'pillow' ? amount * .078 : 0); tz = .409;
    } else if (state.umbrella && side === 1) {
      tx = .51; ty = .44; tz = .21;
      rig.props.holdUmbrella(tx, ty, tz);
    } else if (held?.palm && side === 1) {
      ax -= .18 * held.reach;
      az += .24 * held.reach;
      tx = held.palm.x; ty = held.palm.y; tz = held.palm.z;
    } else if (sharing && side === Math.sign(Math.sin(root.rotation.y))) {
      ax = .208; ay = .384; az = .309;
      tx = .119; ty = .375; tz = .533;
    } else if (held && !held.palm && !wave || figure.familySunbath) {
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
      const reach = reduced ? 1 : Math.sin(Math.PI * Math.min(1, c.actionTicks / 12));
      ax = .28; ay = .43; az = .23;
      // 手前の腕は口元の下で幹を支え、奥の手を枝に向ける。
      const support = side === -Math.sign(Math.sin(root.rotation.y));
      tx = .18; ty = .36 + (support ? .21 : .46) * reach; tz = .59;
    } else if (lean) {
      ax = .248; az = .19;
      tx = .278; ty += lean * (c.gatherSource === 'tree' ? .35 : -.143); tz = .48;
    } else if (moving) {
      tx = .497;
      tz = .026 + swing * .158;
    }
    span(arm, side * ax, ay, az, side * tx, ty, tz, .084, .049);
  }
  rig.face(expression, !reduced && (time + actor.id * .66) % 4.72 > 4.55, light, near, exhale, frame, resident);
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
    const umbrellas = leafUmbrellas(frame.world, frame.layout.figures ?? []);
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
