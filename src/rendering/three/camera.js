import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../../core/config.js';
import { AVOIDANCE_SCALE } from '../scene-layout.js';
import { actorView } from '../../simulation/actors.js';
import { isWalkable } from '../../simulation/spatial.js';
import { shelterPose } from '../../character/shelter-pose.js';
import { birthScene } from '../../character/birth.js';
import { flowerTip } from './grove.js';
import { trunkLift } from './botany.js';

// 光の玉には、生まれた子と同じ立ち位置の補正を使う。誕生後は歩く子の補間位置を追う。
export function birthView({ world, residents, layout, reduced, fraction = 0 }) {
  const scene = world.population?.birth && birthScene(world, world.population.birth.parents[0]);
  if (!scene) return;
  const { parents, spot, elapsed, duration, childId } = scene;
  const adults = parents.map(id => residents.find(r => r.actor.id === id));
  const gathering = childId === null;
  if (gathering && !layout.birthPoint) return;
  const target = childId ? residents.find(r => r.actor.id === childId) : {
    x: spot.x + .5 + layout.birthPoint.shift / AVOIDANCE_SCALE,
    z: spot.y + .5 + layout.birthPoint.shiftY / AVOIDANCE_SCALE,
  };
  if (!target || !adults.every(Boolean)) return;
  // 手の上げ下げと視点が同時に動くよう、tickの間を描画用の時計で補間する。
  const progress = reduced ? (gathering ? .8 : .26) : clamp((elapsed + fraction) / (duration - 1));
  return { adults, target, gathering, progress, hands: [] };
}

// 進入側の斜め前か後ろへ踏み出す。水辺で余地がなければ来た道側に立つ。
function treeDirections(tree, entry, side) {
  if (entry) {
    const x = entry.x - tree.x, z = entry.y - tree.y;
    if (Math.abs(x) + Math.abs(z) === 1) {
      return x ? [[.75 * x, .66], [.75 * x, -.66], [x, 0]]
        : [[side * .66, .75 * z], [-side * .66, .75 * z], [0, z]];
    }
  }
  const angles = entry ? [[.98, -.2], [.46, .89], [.46, -.89]] : [[.46, .89], [.46, -.89]];
  return angles.flatMap(([x, z]) => [[side * x, z], [-side * x, z]]);
}

function treeOffset(world, tree, figure, size, entry) {
  const room = size * .46 + .38 * tree.growth;
  let fallback;
  for (const [across, forward] of treeDirections(tree, entry, figure.shift < 0 ? -1 : 1)) {
    const x = tree.x + .5 + figure.shift / AVOIDANCE_SCALE + room * across;
    const z = tree.y + .5 + room * forward;
    if (!isWalkable(world, Math.floor(x), Math.floor(z))) continue;
    const offset = { x: room * across, z: room * forward };
    fallback ??= offset;
    if (!world.flowers.some(f => Math.hypot(f.x + .5 - x, f.y + .5 - z) < size * .6)) return offset;
  }
  return fallback;
}

// 採取後も足を運ぶまではその場に残す。反対側へ出る一歩でも幹を横切らないよう弧を描く。
function treeStep(tree, position, stance, leaving) {
  const dx = position.x - tree.x, dz = position.y - tree.y;
  const t = clamp(Math.hypot(dx, dz));
  if (!leaving) return { x: stance.x * (1 - t), z: stance.z * (1 - t) };
  const start = Math.atan2(stance.x, stance.z);
  const turn = Math.atan2(dx, dz) - start;
  const angle = start + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
  const radius = THREE.MathUtils.lerp(Math.hypot(stance.x, stance.z), 1, t);
  return { x: radius * Math.sin(angle) - dx, z: radius * Math.cos(angle) - dz };
}

export function residentPositions(world, layout, previous, elapsed) {
  const actors = new Map(world.characters.map(actor => [actor.id, actor]));
  return layout.figures.map(figure => {
    const size = 1.5 * figure.scale;
    const x = figure.position.x + .5 + figure.shift / AVOIDANCE_SCALE;
    const z = figure.position.y + .5 + figure.shiftY / AVOIDANCE_SCALE;
    const actor = actors.get(figure.id);
    const c = actor.character;
    const picking = c.intent === 'forage' || c.intent === 'stockForage';
    const source = figure.fruitEntry && c.carryingFrom;
    const atTree = (picking || c.intent === 'shelter') && c.target && !c.path.length;
    const target = source || (atTree && c);
    const tree = target ? world.trees.find(t => t.x === target.x && t.y === target.y) : undefined;
    const entry = figure.fruitEntry ?? (picking && { x: c.previousX, y: c.previousY });
    const stance = tree && treeOffset(world, tree, figure, size, entry);
    let offset = stance && treeStep(tree, figure.position, stance, source && (c.x !== tree.x || c.y !== tree.y));
    // 木から離れるときに足元と追従先が飛ばないよう、位置補正だけを戻す。
    const last = previous?.find(r => r.actor === actor);
    const from = last?.offset;
    if (from && elapsed >= 0 && !(stance && entry) && !last.departureTree) {
      const dx = (offset?.x ?? 0) - from.x, dz = (offset?.z ?? 0) - from.z;
      const distance = Math.hypot(dx, dz);
      if (distance > elapsed / 360) {
        const t = elapsed / 360 / distance;
        offset = { x: from.x + dx * t, z: from.z + dz * t };
      }
    }
    return { figure, actor, size, offset, seated: figure.seated, fruitTree: picking ? tree : undefined,
      departureTree: source ? tree : undefined,
      x: clamp(x + (offset?.x ?? 0), 0, world.width), z: clamp(z + (offset?.z ?? 0), 0, world.height) };
  });
}

// 季節写真と全景では北を上に固定。地図上の画素から同じ地点へ戻せる。
export function mapCamera(layout) {
  const { pixelWidth, pixelHeight, tile, offsetX, offsetY } = layout;
  const camera = new THREE.OrthographicCamera(-offsetX / tile, (pixelWidth - offsetX) / tile,
    offsetY / tile, -(pixelHeight - offsetY) / tile, .1, 100);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 50, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

// 全景の印とクリック範囲を、真上から見た体の中心にそろえる。
export function mapLayout(world, layout, placement) {
  const figures = residentPositions(world, layout).map(({ figure, size, x, z }) => {
    const width = Math.max(15, size * layout.tile);
    const point = { x: x * layout.tile, y: z * layout.tile };
    const bounds = { left: point.x + layout.offsetX - width / 2,
      top: point.y + layout.offsetY - width / 2, width, height: width };
    return { ...figure, point, bounds };
  });
  figures.sort((a, b) => a.point.y - b.point.y || Number(a.focused) - Number(b.focused) || a.id - b.id);
  return { ...layout, figures, placement, overhead: true,
    characterBounds: figures.find(f => f.focused)?.bounds };
}

// 行き先のマスと眺める株は別。視線と同じ対象の花の芯を使う。
function watchedFlower(world, subject) {
  if (subject.figure.pose?.moving) return;
  const c = subject.actor.character;
  if (c.action === 'inspect' && c.inspectKind === 'flower') {
    const flower = world.flowers.find(f => f.id === c.inspectFlowerId);
    return flower && flowerTip(flower);
  }
  if (c.action !== 'shelter') return;
  const look = shelterPose(actorView(world, subject.actor));
  if (look?.subject !== 'flower') return;
  const flower = world.flowers.find(f => f.x === look.target.x && f.y === look.target.y);
  return flower && flowerTip(flower);
}

// 蛍を画面の中央付近に保ち、画角に余裕があれば住人、寝床、岸の順に構図へ加える。
function fireflyCenter({ world, residents }, id, halfWidth, distance) {
  const fly = world.fireflies.find(f => f.id === id && f.phase === 'glow');
  if (!fly) return;
  const x = fly.x + .5, z = fly.y + .5;
  // 手前ほど画角に収まる横幅が狭くなるので、カメラまでの距離も考慮する。
  const room = halfWidth * distance / Math.hypot(halfWidth, distance);
  let nearest = Infinity, center = { x, z };
  function consider(cx, cz, radius) {
    const gap = Math.hypot(cx - x, cz - z);
    if (gap >= nearest || gap / 2 + radius > room) return;
    nearest = gap;
    center = { x: (x + cx) / 2, z: (z + cz) / 2 };
  }
  for (const r of residents) consider(r.x, r.z, r.size * .55);
  if (nearest === Infinity) {
    for (const nest of world.nests) consider(nest.x + .5, nest.y + .5, 1.25);
  }
  if (nearest === Infinity) {
    world.tiles.forEach((cell, i) => {
      if (cell.shore) consider(i % world.width + .5, Math.floor(i / world.width) + .5, .5);
    });
  }
  return center;
}

function highlightCenter(frame, subject, shot, halfWidth, distance) {
  if (shot.key === 'firefly') return fireflyCenter(frame, shot.fireflyId, halfWidth, distance);
  const guest = frame.watchedGuest;
  if (guest && shot.key === 'guest') return { x: guest.x, z: guest.z };
  if (shot.point) return { x: shot.point.x + .5, z: shot.point.y + .5 };
  if (!guest || Math.hypot(guest.x - subject.x, guest.z - subject.z) > 12) return;
  return { x: (guest.x + subject.x) / 2, z: (guest.z + subject.z) / 2 };
}

// 来訪者と見守る子の間を狙ったまま、手前で大写しになる別の子の頭を画面下へよける。
function visitPitch(residents, subject, center, yaw, pitch, aim, distance, halfAngle, aspect) {
  const x = Math.sin(yaw), z = Math.cos(yaw);
  let result = pitch;
  for (const r of residents) {
    if (r === subject) continue;
    const dx = r.x - center.x, dz = r.z - center.z;
    const toward = dx * x + dz * z, across = Math.abs(dx * z - dz * x);
    const gap = distance - toward;
    if (gap <= 0 || gap >= 3.5 * r.size) continue;
    const width = gap * Math.tan(halfAngle) * aspect;
    const height = r.size * .5 - aim;
    // 画面下端の視線が体の球に接する角度。遠い子や横を通り抜ける子への補正は弱める。
    const sine = (distance * Math.sin(halfAngle) + r.size * .59) / Math.hypot(toward, height);
    const clear = Math.atan2(height, toward) + Math.asin(Math.min(1, sine)) - halfAngle;
    const weight = (1 - THREE.MathUtils.smoothstep(gap / r.size, 2, 3.5))
      * (1 - THREE.MathUtils.smoothstep(across, width, width + r.size));
    result = Math.max(result, THREE.MathUtils.lerp(pitch, Math.min(.78, clear), weight));
  }
  return result;
}

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(38, 1, .08, 100);
  let tourView;
  let closeUp;
  let glance;
  return (frame, view, width, height) => {
    const { layout, focus, residents, reduced, birth } = frame;
    const subject = residents.find(r => r.figure === focus);
    const inset = Math.min(view.right || 0, width * .6);
    let distance = (view.zoom ?? 1) * (view.preview ? 7.3 : view.watch ? 7.7 : 12.3);
    const shot = view.tour?.shot;
    const halfAngle = camera.fov * Math.PI / 360;
    const target = view.center ? { x: view.center.x + .5, z: view.center.y + .5 }
      : shot && highlightCenter(frame, subject, shot, distance * Math.tan(halfAngle) * width / height, distance);
    const center = target ?? {
      x: subject.x + (layout.partnerShift || 0) / AVOIDANCE_SCALE,
      z: subject.z,
    };
    const family = birth && !target && !view.zoom && view.yaw == null && view.pitch == null
      && (birth.adults.includes(subject) || birth.target === subject);
    let pitch = view.pitch ?? (view.preview ? .39 : view.watch ? .29 : .67);
    let yaw = view.yaw ?? (view.preview ? -.36 : -.18);
    let aim = target ? .35 : subject.size * (view.watch ? .48 : .35);
    if (family) {
      // 親の並びを横から見渡し、パネルの左側に光の玉と両親を一緒に収める。
      const [a, b] = birth.adults;
      const x = (Math.min(a.x, b.x, birth.target.x) + Math.max(a.x, b.x, birth.target.x)) / 2;
      const z = (Math.min(a.z, b.z, birth.target.z) + Math.max(a.z, b.z, birth.target.z)) / 2;
      const span = Math.max(...[a, b, birth.target].map(r => Math.hypot(r.x - x, r.z - z) + (r.size ?? 1) * .6));
      const blend = reduced ? 1 : THREE.MathUtils.smoothstep(birth.gathering ? birth.progress : 1 - birth.progress, 0, .21);
      const side = b.x >= a.x ? 1 : -1;
      center.x = THREE.MathUtils.lerp(center.x, x, blend);
      center.z = THREE.MathUtils.lerp(center.z, z, blend);
      yaw = THREE.MathUtils.lerp(yaw, Math.atan2((a.z - b.z) * side, Math.abs(b.x - a.x)), blend);
      pitch = THREE.MathUtils.lerp(pitch, view.watch ? .24 : .43, blend);
      aim = THREE.MathUtils.lerp(aim, .84, blend);
      const fit = span * Math.max(1.8, 3.6 * height / (width - inset));
      distance = THREE.MathUtils.lerp(distance, Math.max(view.watch ? 5.3 : 7, fit), blend);
    }
    const visit = frame.watchedGuest && target && shot?.key === focus.id
      && !view.center && !view.zoom && view.yaw == null && view.pitch == null;
    if (visit) pitch = visitPitch(residents, subject, center, yaw, pitch, aim, distance, halfAngle, width / height);
    const automatic = !view.center && !view.zoom && view.yaw == null && view.pitch == null;
    if (view.tour && tourView && !reduced && automatic) {
      const blend = 1 - Math.exp(-Math.max(0, view.elapsed ?? 0) / 340);
      center.x = THREE.MathUtils.lerp(tourView.x, center.x, blend);
      center.z = THREE.MathUtils.lerp(tourView.z, center.z, blend);
      // 来訪者を紹介し終えた後も、見下ろす角度と注視点の高さを一緒に戻す。
      pitch = THREE.MathUtils.lerp(tourView.pitch, pitch, blend);
      aim = THREE.MathUtils.lerp(tourView.aim, aim, blend);
    }
    tourView = view.tour && automatic ? { ...center, pitch, aim } : null;
    const watch = view.watch && !view.tour && automatic && !family;
    if (watch && !frame.gift) {
      const tip = watchedFlower(frame.world, subject);
      let dx = 0, dz = 0;
      if (subject.fruitTree && !subject.figure.pose?.moving) {
        // 実を見上げ、大樹では足元と主枝が一緒に収まる距離まで引く。
        const factor = 1 + (subject.fruitTree.giant ?? 0);
        aim = aim * factor + trunkLift(subject.fruitTree);
        distance *= factor;
      } else if (subject.seated) {
        // 向かい合う二人を横から、四方に広がった輪を斜めから映す。
        const c = subject.actor.character;
        const fire = frame.world.campfire;
        const group = residents.filter(r => r.seated);
        const across = group.length === 2 && group.every(({ actor: { character } }) =>
          character.x === c.x || character.y === c.y);
        const direction = Math.atan2(fire.x - c.x, fire.y - c.y);
        yaw = direction + (direction >= 0 ? -1 : 1) * (across ? 1.5 : .85);
        pitch = across ? .29 : .49;
        dx = (fire.x + .5 - center.x) * .86;
        dz = (fire.y + .5 - center.z) * .86;
      } else if (tip) {
        const direction = Math.atan2(tip.x - subject.x, tip.z - subject.z);
        // すぐ手前のつぼみは顔を透かす範囲から外れるまで側面へ回る。
        const close = Math.hypot(tip.x - subject.x, tip.z - subject.z) < 1.6;
        yaw = direction + (direction >= 0 ? -1 : 1) * (close ? 1.25 : .91);
        dx = (tip.x - center.x) * .42;
        dz = (tip.z - center.z) * .42;
        pitch = .21;
      }
      if (!reduced && glance?.actor === subject.actor && frame.time >= glance.time) {
        const t = 1 - Math.exp(-(frame.time - glance.time) * 2.8);
        yaw = THREE.MathUtils.lerp(glance.yaw, yaw, t);
        pitch = THREE.MathUtils.lerp(glance.pitch, pitch, t);
        dx = THREE.MathUtils.lerp(glance.dx, dx, t);
        dz = THREE.MathUtils.lerp(glance.dz, dz, t);
        aim = THREE.MathUtils.lerp(glance.aim, aim, t);
        distance = THREE.MathUtils.lerp(glance.distance, distance, t);
      }
      center.x += dx;
      center.z += dz;
      glance = { actor: subject.actor, time: frame.time, yaw, pitch, dx, dz, aim, distance };
    } else glance = null;
    // 3マス先の株と手を同じ画角に入れ、顔も横から見える方向に回り込む。
    // 中断時は発光をすぐに止め、カメラの寄りだけを短く残す。
    const returning = !reduced && closeUp?.actor === subject.actor && frame.time >= closeUp.time;
    if (watch && (frame.gift || returning)) {
      const { flower, side } = frame.gift ?? closeUp;
      let strength = frame.gift?.strength ?? 0;
      if (returning) {
        const t = 1 - Math.exp(-(frame.time - closeUp.time) * 9);
        strength = THREE.MathUtils.lerp(closeUp.strength, strength, t);
      }
      closeUp = frame.gift || strength > .001 ? { actor: subject.actor, time: frame.time, strength, flower, side } : null;
      center.x += (flower.x - center.x) * .5 * strength;
      center.z += (flower.z - center.z) * .5 * strength;
      aim = THREE.MathUtils.lerp(aim, (aim + flower.y) / 2, strength);
      yaw = THREE.MathUtils.lerp(yaw, .98 * side, strength);
      pitch = THREE.MathUtils.lerp(pitch, .12, strength);
      distance = THREE.MathUtils.lerp(distance, Math.max(3.35, 5.5 * height / width), strength);
    } else closeUp = null;
    camera.aspect = width / height;
    camera.setViewOffset(width, height, inset / 2, 0, width, height);
    camera.position.set(center.x + distance * Math.sin(yaw) * Math.cos(pitch),
      aim + distance * Math.sin(pitch), center.z + distance * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(center.x, aim, center.z);
    camera.updateMatrixWorld();
    const range = clamp(Math.ceil(distance * Math.max(1.5, camera.aspect * .85)), 12, 42);
    return { camera, center, range, pitch, yaw, distance };
  };
}

export function projectScene(frame, width, height) {
  const { layout, camera, residents, targets, center, pitch, yaw, distance } = frame;
  // 次の描画でも同じカメラを使うため、クリック判定には表示時の行列を残す。
  const view = camera.matrixWorldInverse.clone();
  const projection = camera.projectionMatrix.clone();
  const rayCamera = {
    isPerspectiveCamera: camera.isPerspectiveCamera,
    matrixWorld: camera.matrixWorld.clone(),
    projectionMatrixInverse: camera.projectionMatrixInverse.clone(),
  };
  const point = new THREE.Vector3();
  function screenPoint(point) {
    point.applyMatrix4(projection);
    return { x: (1 + point.x) * width / 2, y: (1 - point.y) * height / 2, depth: point.z };
  }
  const radiusAt = (z, radius) => radius * height * projection.elements[5] / (-2 * z);
  const figures = residents.map(({ figure, actor, size, seated, x, z }) => {
    const sleep = actor.character.action === 'sleep' && !figure.pose?.moving;
    const y = size * (sleep ? .32 : seated ? .397 : .5);
    point.set(x, y, z).applyMatrix4(view);
    const r = radiusAt(point.z, size * .55);
    const pixel = screenPoint(point);
    const halfHeight = r * (sleep ? .77 : seated ? .86 : 1);
    const bounds = { left: pixel.x - r, top: pixel.y - halfHeight, width: 2 * r, height: 2 * halfHeight };
    const tile = { x: actor.character.x, y: actor.character.y };
    return { ...figure, bounds, tile, screen: pixel };
  }).filter(f => f.screen.depth >= -1 && f.screen.depth <= 1);
  function pick(x, y) {
    const hits = figures.filter(f => Math.hypot((x - f.screen.x) / f.bounds.width,
      (y - f.screen.y) / f.bounds.height) <= .51).sort((a, b) => a.screen.depth - b.screen.depth);
    if (hits.length) return { actor: true, actorIds: hits.map(f => f.id), tile: hits[0].tile };
    // 枝先や花の投影は住人以外を押したときだけ。深さが同じなら先に登録した対象を選ぶ。
    let hit, depth = Infinity;
    for (const target of targets) {
      point.copy(target).applyMatrix4(view);
      if (-point.z < distance * .56 && target.y >= .3) continue;
      const radius = radiusAt(point.z, target.radius);
      const pixel = screenPoint(point);
      if (pixel.depth < -1 || pixel.depth > 1 || pixel.depth >= depth) continue;
      if (Math.hypot(x - pixel.x, y - pixel.y) <= radius) {
        hit = target;
        depth = pixel.depth;
      }
    }
    if (hit) return { tile: hit.tile };
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: x * 2 / width - 1, y: 1 - y * 2 / height }, rayCamera);
    if (!ray.ray.intersectPlane(ground, point)) return {};
    const tx = Math.floor(point.x), ty = Math.floor(point.z);
    if (tx >= 0 && tx < layout.width && ty >= 0 && ty < layout.height) return { tile: { x: tx, y: ty } };
    return {};
  }
  const step = 2 * distance / (height * projection.elements[5]);
  function pan(dx, dy) {
    const forward = dy / Math.sin(pitch);
    return { x: clamp(center.x - .5 - (Math.cos(yaw) * dx + Math.sin(yaw) * forward) * step, 0, layout.width - 1),
      y: clamp(center.z - .5 - (Math.cos(yaw) * forward - Math.sin(yaw) * dx) * step, 0, layout.height - 1) };
  }
  function tileBox(tile) {
    const points = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([dx, dz]) =>
      screenPoint(point.set(tile.x + dx, .03, tile.y + dz).applyMatrix4(view)));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    return { points, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }
  return { ...layout, figures, pixelWidth: width, pixelHeight: height,
    placement: { width, height, left: 0, top: 0 }, characterBounds: figures.find(f => f.focused)?.bounds,
    pick, tileBox, pan, yaw, pitch };
}
