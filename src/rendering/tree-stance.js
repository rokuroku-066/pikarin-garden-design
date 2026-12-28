import { clamp } from '../core/config.js';
import { distance, isWalkable } from '../simulation/spatial.js';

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

function treeOffset(world, tree, shift, size, entry) {
  const room = size * .46 + .38 * tree.growth;
  let fallback;
  for (const [across, forward] of treeDirections(tree, entry, shift < 0 ? -1 : 1)) {
    const x = tree.x + .5 + shift + room * across;
    const z = tree.y + .5 + room * forward;
    if (!isWalkable(world, Math.floor(x), Math.floor(z))) continue;
    const offset = { x: room * across, z: room * forward };
    fallback ??= offset;
    if (!world.flowers.some(f => Math.hypot(f.x + .5 - x, f.y + .5 - z) < size * .6)) return offset;
  }
  return fallback;
}

// 木を離れる一歩は、実際に立っていた側から弧を描いて進路に合流する。
function leaveTree(last, position) {
  const { tree, stance } = last;
  const dx = position.x - tree.x, dz = position.y - tree.y;
  const t = Math.hypot(dx, dz);
  if (t >= 1) return;
  if (!t) return last;
  const start = Math.atan2(stance.x, stance.z);
  const turn = Math.atan2(dx, dz) - start;
  const angle = start + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
  const radius = Math.hypot(stance.x, stance.z) * (1 - t) + t;
  const offset = { x: radius * Math.sin(angle) - dx, z: radius * Math.cos(angle) - dz };
  return { tree, stance, offset };
}

// 立つ側は足を踏み入れるときに決め、行動が終わったり木や花が変化してもそのまま使う。
export function treeStance(world, c, figure, from, shift) {
  const last = from?.treeStance;
  const { position, pose } = figure;
  if (from && !from.pose?.moving && !distance(position, from.position)) return last;
  if (last && distance(c, last.tree)) return pose?.moving ? leaveTree(last, position) : undefined;
  const picking = c.intent === 'forage' || c.intent === 'stockForage';
  const atTree = (picking || c.intent === 'shelter') && c.target && !c.path.length;
  const holding = c.carrying === 'fruit' && c.carryingFrom && !distance(c, c.carryingFrom);
  if (!last && !atTree && !holding) return;
  const tree = last?.tree ?? world.trees.find(t => !distance(c, t));
  if (!tree) return;
  const entry = (picking || holding) && { x: c.previousX, y: c.previousY };
  const stance = last?.stance ?? treeOffset(world, tree, shift, 1.5 * figure.scale, entry);
  if (!stance) return;
  const t = 1 - clamp(Math.hypot(position.x - tree.x, position.y - tree.y));
  return { tree, stance, offset: { x: stance.x * t, z: stance.z * t } };
}
