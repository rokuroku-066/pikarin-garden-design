import { findPath, isWalkable } from '../simulation/spatial.js';

/** 北の縁と中心のどちらを使う場合も、寝床は陸地に限る。 */
export function isNestBuildingPoint(world, point) {
  const nest = world.nest;
  if (!nest || !point || !isWalkable(world, nest.x, nest.y)
    || !isWalkable(world, point.x, point.y)) return false;
  return point.x === nest.x && (point.y === nest.y || point.y === nest.y - 1);
}

/** 北の縁を優先し、到達できなければ中心を使う。実作業と出発時の帰路見積りで共有する。 */
export function nestBuildingPlan(world, from = world.character) {
  const nest = world.nest;
  if (!nest || !from || !isWalkable(world, nest.x, nest.y)
    || !isWalkable(world, from.x, from.y)) return null;
  const center = { x: nest.x, y: nest.y };
  for (const target of [{ x: nest.x, y: nest.y - 1 }, center]) {
    if (!isNestBuildingPoint(world, target)) continue;
    const path = findPath(world, from, target);
    if (path !== null) return { target, path };
  }
  return null;
}
