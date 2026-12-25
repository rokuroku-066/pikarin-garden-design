import * as THREE from '../../vendor/three.module.js';
import { clamp } from '../../core/config.js';

// 2Dの重なり回避は原画の幅に合わせてある。移動経路はそのままに、回避量だけを立体の幅に合わせる。
const SHIFT_SCALE = 22;
export function residentPositions(world, layout) {
  const actors = new Map(world.characters.map(actor => [actor.id, actor]));
  return (layout.figures ?? []).map(figure => ({
    figure, actor: actors.get(figure.id), size: 1.65 * figure.scale,
    x: figure.position.x + .5 + figure.shift / SHIFT_SCALE,
    z: figure.position.y + .5 + figure.shiftY / SHIFT_SCALE,
  }));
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
  return { ...layout, figures, placement, overhead: true,
    characterBounds: figures.find(f => f.focused)?.bounds };
}

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(38, 1, .08, 100);
  let tourCenter;
  let closeUp;
  return (frame, view, width, height) => {
    const { layout, focus, residents, reduced } = frame;
    const subject = residents.find(r => r.figure === focus);
    const target = view.center;
    const center = target ? { x: target.x + .5, z: target.y + .5 } : {
      x: subject.x + (layout.partnerShift || 0) / SHIFT_SCALE,
      z: subject.z,
    };
    if (view.tour && tourCenter && !reduced) {
      const blend = 1 - Math.exp(-Math.max(0, view.elapsed) / 340);
      center.x = THREE.MathUtils.lerp(tourCenter.x, center.x, blend);
      center.z = THREE.MathUtils.lerp(tourCenter.z, center.z, blend);
    }
    tourCenter = view.tour ? center : null;
    let pitch = view.pitch ?? (view.preview ? .39 : view.watch ? .29 : .67);
    let yaw = view.yaw ?? (view.preview ? -.36 : -.18);
    let distance = (view.zoom ?? 1) * (view.preview ? 7.3 : view.watch ? 7.7 : 12.3);
    let aim = target ? .35 : subject.size * (view.watch ? .48 : .35);
    // 3マス先の株と手を同じ画角に入れ、顔も横から見える方向に回り込む。
    if (frame.gift && view.watch && !view.tour && !target && !view.zoom && view.yaw == null) {
      const { flower, side } = frame.gift;
      // 行動の進みはtick単位なので、フレームの間は視点だけをなめらかにする。
      let strength = frame.gift.strength;
      if (!reduced && closeUp?.actor === subject.actor && frame.time >= closeUp.time) {
        const t = 1 - Math.exp(-(frame.time - closeUp.time) * 9);
        strength = THREE.MathUtils.lerp(closeUp.strength, strength, t);
      }
      closeUp = { actor: subject.actor, time: frame.time, strength };
      center.x += (flower.x - center.x) * .5 * strength;
      center.z += (flower.z - center.z) * .5 * strength;
      aim = THREE.MathUtils.lerp(aim, (aim + flower.y) / 2, strength);
      yaw = THREE.MathUtils.lerp(yaw, .98 * side, strength);
      pitch = THREE.MathUtils.lerp(pitch, .12, strength);
      distance = THREE.MathUtils.lerp(distance, Math.max(3.35, 5.5 * height / width), strength);
    } else closeUp = null;
    camera.aspect = width / height;
    const inset = Math.min(view.right || 0, width * .6);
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
  const point = new THREE.Vector3();
  const project = (x, y, z) => {
    point.set(x, y, z).project(camera);
    return { x: (1 + point.x) * width / 2, y: (1 - point.y) * height / 2, depth: point.z };
  };
  const objects = targets.filter(target => {
    point.set(target.x, target.y, target.z).applyMatrix4(camera.matrixWorldInverse);
    return -point.z >= distance * .56 || target.y < .3;
  }).map(target => {
    const pixel = project(target.x, target.y, target.z);
    return { ...pixel, tile: target.tile, radius: radiusAt(target, target.radius) };
  });
  function radiusAt(p, radius) {
    point.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
    return radius * height * camera.projectionMatrix.elements[5] / (-2 * point.z);
  }
  const figures = residents.map(({ figure, actor, size, x, z }) => {
    const sleep = actor.character.action === 'sleep' && !figure.pose?.moving;
    const y = size * (sleep ? .32 : .5);
    const pixel = project(x, y, z);
    const r = radiusAt({ x, y, z }, size * .55);
    const halfHeight = sleep ? r * .77 : r;
    const bounds = { left: pixel.x - r, top: pixel.y - halfHeight, width: 2 * r, height: 2 * halfHeight };
    const tile = { x: actor.character.x, y: actor.character.y };
    return { ...figure, bounds, tile, screen: pixel };
  }).filter(f => f.screen.depth >= -1 && f.screen.depth <= 1);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Raycaster();
  function pick(x, y) {
    const hits = figures.filter(f => Math.hypot((x - f.screen.x) / f.bounds.width,
      (y - f.screen.y) / f.bounds.height) <= .51).sort((a, b) => a.screen.depth - b.screen.depth);
    if (hits.length) return { actor: true, actorIds: hits.map(f => f.id), tile: hits[0].tile };
    const hit = objects.filter(o => o.depth >= -1 && o.depth <= 1 && Math.hypot(x - o.x, y - o.y) <= o.radius)
      .sort((a, b) => a.depth - b.depth)[0];
    if (hit) return { tile: hit.tile };
    ray.setFromCamera({ x: x * 2 / width - 1, y: 1 - y * 2 / height }, camera);
    if (!ray.ray.intersectPlane(ground, point)) return {};
    const tx = Math.floor(point.x), ty = Math.floor(point.z);
    if (tx >= 0 && tx < layout.width && ty >= 0 && ty < layout.height) return { tile: { x: tx, y: ty } };
    return {};
  }
  const step = 2 * distance / (height * camera.projectionMatrix.elements[5]);
  function pan(dx, dy) {
    const forward = dy / Math.sin(pitch);
    return { x: clamp(center.x - .5 - (Math.cos(yaw) * dx + Math.sin(yaw) * forward) * step, 0, layout.width - 1),
      y: clamp(center.z - .5 - (Math.cos(yaw) * forward - Math.sin(yaw) * dx) * step, 0, layout.height - 1) };
  }
  function tileBox(tile) {
    const points = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([dx, dz]) => project(tile.x + dx, .03, tile.y + dz));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    return { points, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }
  return { ...layout, figures, pixelWidth: width, pixelHeight: height,
    placement: { width, height, left: 0, top: 0 }, characterBounds: figures.find(f => f.focused)?.bounds,
    pick, tileBox, pan, yaw, pitch };
}
