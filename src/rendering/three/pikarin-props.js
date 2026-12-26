import * as THREE from '../../vendor/three.module.js';
import { heldTreasure } from '../../character/treasures.js';
import { currentVisit } from '../../character/flower-memory.js';
import { flowerTip } from './grove.js';
import { span } from './pikarin-model.js';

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
  const memento = new THREE.MeshBasicMaterial();
  const beads = [];
  const stalk = new THREE.Group();
  stalk.name = 'umbrella-stalk';
  rig.root.add(stalk);
  const stem = Array.from({ length: 3 }, () => parts.mesh(stalk, 'stalk', parts.tint('#779139')));
  const grip = new THREE.Vector3();
  const palm = new THREE.Vector3();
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
  function update(state) {
    const { view, resident, time, reduced, outing, gesture, amount, eating, umbrella, sharing, company, asleep } = state;
    const { social, character: c, actor } = view;
    const { figure, size, x, z } = resident;
    const { action, actionTicks } = c;
    const { root, body } = rig;
    resident.rollingFruit = null;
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
    if (asleep) return null;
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
      const leaf = show('umbrella', umbrella.shift / 40, 1.33 - umbrella.rise / 40 + .017 * Math.sin(time * 3), -.19);
      leaf.scale.set(umbrella.radius / 40, 1, .65);
      leaf.rotation.x = -.24;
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
    if (['invite', 'play'].includes(social.task?.kind) || social.response?.kind === 'invite') {
      spark('play', .64 * Math.sin(time * 2), .19 + Math.abs(Math.sin(time * 2.4)) * .22, .52, 1.6);
    }
    if (sharing) {
      const tip = flowerTip(sharing.flower);
      target.set(tip.x - x, tip.y - root.position.y, tip.z - z)
        .applyAxisAngle(THREE.Object3D.DEFAULT_UP, -root.rotation.y).divideScalar(size);
      for (let i = 0; i < 3; i++) {
        const t = reduced ? (i + 1) / 4 : (actionTicks / 8 + i / 3) % 1;
        flower.set(.082 * Math.sin(root.rotation.y), .376, .556).lerp(target, t);
        spark('gift' + i, flower.x, flower.y + .066 * Math.sin(t * Math.PI), flower.z, .42 - t * .26);
      }
    }
    if (figure.familySunbath || amount > 0 && c.light > 0) {
      spark('habit', 0, .35 + amount * .07, .515, (figure.familySunbath ? 1.45 : amount) * c.light / 100);
    }
    if (!state.moving && c.action === 'chop' && c.cutTarget && !c.path.length && !c.carrying) {
      const reach = Math.hypot(c.cutTarget.x - c.x, c.cutTarget.y - c.y) / size - .46;
      const swing = reduced ? 0 : .5 - .5 * Math.cos(actionTicks * Math.PI / 6);
      const axe = show('axe', 0, .31, .466);
      axe.scale.z = reach;
      axe.rotation.x = swing * 1.17 - .96;
      return axe.position;
    }

    const treasure = heldTreasure(view);
    const wind = outing?.kind === 'wind';
    const gift = wind ? outing.color : social.packed && social.decoration?.color;
    const kind = treasure?.kind ?? (gift ? 'flower' : wind ? 'leaf' : social.seed ? 'seed' : social.fruit ? 'fruit' : c.carrying);
    if (!kind) return null;
    if (kind === 'flower' || kind === 'petal') petal.color.set(gift || treasure?.color || '#f5acbe');
    const lift = gesture === 'fruit' ? .138 * amount : eating ? .25 : treasure && view.treasures.viewing ? .093 : 0;
    const lower = state.moving ? 0 : action === 'build' || action === 'lightFire' || action === 'storeFruit' || social.task?.kind === 'plant'
      ? Math.min(.23, .23 * actionTicks / (action === 'build' ? 24 : 10)) : 0;
    const hand = show(kind, figure.wave ? (figure.wave.right ? -.33 : .33) : 0,
      body.position.y + .296 + lift - lower, .53 + .04 * lift);
    hand.rotation.set(0, 0, 0);
    // 材料と宝物は体の脇で支える。歩幅の合間も持つ手を変えず、作業に入ったら両手に戻す。
    const material = c.carrying === kind && (kind === 'leaf' || kind === 'twig') && !wind &&
      (action === 'walk' || state.moving);
    if ((material || treasure && !view.treasures.viewing) && !figure.wave && outing?.kind !== 'roll') {
      // 右へ向くと持ち手が体の奥に回るので、肩から材料までを一緒に前へ差し出す。
      const reach = material ? THREE.MathUtils.smoothstep(Math.sin(root.rotation.y), .4, 1) : 0;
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
      }
      return { palm, reach };
    }
    treasure?.beads?.forEach(({ color }, i, all) => {
      beads[i] ??= new THREE.MeshStandardMaterial({ roughness: .36 });
      beads[i].color.set(color);
      const side = i - (all.length - 1) / 2;
      show('bead', hand.position.x + .066 * side, hand.position.y - .092 + Math.abs(side) * .016,
        hand.position.z + .094, 'bead' + i, beads[i]);
    });
    if (outing?.kind === 'roll' || wind && !outing.caught) {
      const phase = Math.min(1, (outing.age + 1) / 5);
      const y = wind ? .76 + .08 * Math.sin(time * 6) : .3 - .2 * phase + .055 * Math.sin(phase * Math.PI * 2);
      hand.position.set(0, y, .56 + .39 * phase);
      hand.rotation.z = time * 2;
      if (kind === 'fruit') resident.rollingFruit = hand.getWorldPosition(new THREE.Vector3());
      return null;
    }
    return hand.position;
  }
  function dispose() {
    for (const material of [petal, memento, ...beads]) material.dispose();
  }
  return { update, holdUmbrella, dispose };
}
