import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../../core/config.js';
import { AVOIDANCE_SCALE } from '../scene-layout.js';
import { actorView } from '../../simulation/actors.js';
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

export function residentPositions(world, layout) {
  const actors = new Map(world.characters.map(actor => [actor.id, actor]));
  return layout.figures.map(figure => {
    const size = 1.5 * figure.scale;
    const x = figure.position.x + .5 + figure.shift / AVOIDANCE_SCALE;
    const z = figure.position.y + .5 + figure.shiftY / AVOIDANCE_SCALE;
    const actor = actors.get(figure.id);
    const c = actor.character;
    const { tree, offset } = figure.treeStance ?? {};
    const picking = (c.intent === 'forage' || c.intent === 'stockForage') && c.target && !c.path.length;
    const fruitTree = picking ? world.trees.find(t => t.x === c.x && t.y === c.y) : undefined;
    const leaving = tree && world.trees.includes(tree) && c.carrying === 'fruit' && c.carryingFrom
      && c.carryingFrom.x === tree.x && c.carryingFrom.y === tree.y;
    return { figure, actor, size, offset, seated: figure.seated, fruitTree,
      departureTree: leaving ? tree : undefined,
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

// 寝顔の見える側を往復する。寄り引きと回り込みの周期をずらし、毎回違う角度から寝床を見渡す。
function sleepView(frame, subject, watch, last) {
  const c = subject.actor.character;
  if (c.action === 'sleep' && !subject.figure.pose?.moving) {
    const age = (c.actionTicks ?? 0) + (frame.fraction ?? 0);
    const enter = THREE.MathUtils.smoothstep(age, 0, 16);
    const close = .5 - .5 * Math.cos(age * 2 * Math.PI / 136);
    const across = Math.sin(age * 2 * Math.PI / 196 - .52);
    return {
      actor: subject.actor, time: frame.time,
      yaw: enter * (.16 + .48 * across),
      pitch: enter * (watch ? .16 - .19 * close : -.025 - .20 * close),
      zoom: enter * (watch ? .04 - .23 * close : -.025 - .26 * close),
    };
  }
  // 目覚めた瞬間の構図から普段の追従へ戻す。停止中の再描画では進めない。
  if (!last || last.actor !== subject.actor || !(frame.time >= last.time)) return;
  const back = 1 - THREE.MathUtils.smoothstep(frame.time - last.time, 0, 1.6);
  if (back) return { ...last, back };
}

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(38, 1, .08, 100);
  let tourView;
  let closeUp;
  let glance;
  let sleep;
  return (frame, view, width, height) => {
    const { layout, focus, residents, reduced, birth } = frame;
    const subject = residents.find(r => r.figure === focus);
    const inset = Math.min(view.right || 0, width * .6);
    const normalDistance = view.preview ? 7.3 : view.watch ? 7.7 : 12.3;
    let distance = (view.zoom ?? 1) * normalDistance;
    const shot = view.tour?.shot;
    const halfAngle = camera.fov * Math.PI / 360;
    const target = view.center ? { x: view.center.x + .5, z: view.center.y + .5 }
      : shot && highlightCenter(frame, subject, shot, distance * Math.tan(halfAngle) * width / height, distance);
    const center = target ?? {
      x: subject.x + (layout.partnerShift || 0) / AVOIDANCE_SCALE,
      z: subject.z,
    };
    const automatic = !view.center && !view.zoom && view.yaw == null && view.pitch == null;
    const family = birth && !target && automatic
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
    const visit = frame.watchedGuest && target && shot?.key === focus.id && automatic;
    if (visit) pitch = visitPitch(residents, subject, center, yaw, pitch, aim, distance, halfAngle, width / height);
    const following = automatic && !reduced && !view.preview && !family && !target
      && (!shot || shot.key === focus.id);
    const lastSleep = sleep;
    sleep = following ? sleepView(frame, subject, view.watch, lastSleep) : null;
    if (sleep) {
      const weight = sleep.back ?? 1;
      yaw += weight * sleep.yaw;
      pitch += weight * sleep.pitch;
      if (!sleep.back) {
        // 狭い画面でも二人の寝顔を収める。片方が手前に来る分にも余白を取る。
        const neighbor = layout.dreamNeighborId && residents.find(r => r.figure.id === layout.dreamNeighborId);
        const span = neighbor ? Math.max(...[subject, neighbor].map(r =>
          Math.hypot(r.x - center.x, r.z - center.z) + .62 * r.size)) : 0;
        const fit = span * Math.hypot(1, height / ((width - inset) * Math.tan(halfAngle)));
        // 夢の相手が変わっても、必要な余白だけをなめらかに調整する。
        const margin = Math.max(0, fit - normalDistance * (1 + sleep.zoom));
        sleep.margin = lastSleep?.actor === subject.actor && frame.time >= lastSleep.time
          ? THREE.MathUtils.lerp(lastSleep.margin, margin, 1 - Math.exp((lastSleep.time - frame.time) * 4)) : margin;
      }
      distance += weight * (normalDistance * sleep.zoom + sleep.margin);
    }
    if (view.tour && tourView && !reduced && automatic) {
      const blend = 1 - Math.exp(-Math.max(0, view.elapsed ?? 0) / 340);
      center.x = THREE.MathUtils.lerp(tourView.x, center.x, blend);
      center.z = THREE.MathUtils.lerp(tourView.z, center.z, blend);
      // 来訪者を紹介し終えた後も、見下ろす角度と注視点の高さを一緒に戻す。
      pitch = THREE.MathUtils.lerp(tourView.pitch, pitch, blend);
      aim = THREE.MathUtils.lerp(tourView.aim, aim, blend);
      yaw = THREE.MathUtils.lerp(tourView.yaw, yaw, blend);
      distance = THREE.MathUtils.lerp(tourView.distance, distance, blend);
    }
    tourView = view.tour && automatic ? { ...center, pitch, aim, yaw, distance } : null;
    const watch = view.watch && !view.tour && automatic && !family;
    if (watch && !frame.gift) {
      const tip = watchedFlower(frame.world, subject);
      let dx = 0, dz = 0;
      if (subject.fruitTree && !subject.figure.pose?.moving) {
        // 大樹に育つほど枝を追う量を減らし、幹のそばの顔と手元に寄ったまま映す。
        aim += trunkLift(subject.fruitTree) * (1 - (subject.fruitTree.giant ?? 0));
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
      }
      center.x += dx;
      center.z += dz;
      glance = { actor: subject.actor, time: frame.time, yaw, pitch, dx, dz, aim };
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
    const sleepZoom = sleep && distance / normalDistance;
    return { camera, center, range, pitch, yaw, distance, sleepZoom };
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
    pick, tileBox, pan, yaw, pitch, sleepZoom: frame.sleepZoom };
}
