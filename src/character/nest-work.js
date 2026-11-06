import { findPath, isWalkable } from '../simulation/spatial.js';

/** 保存済みの中心作業も認める。寝床そのものが陸地にあることは両足場で必要。 */
export function isNestBuildingPoint(world, point) {
  const nest = world.nest;
  if (!nest || !point || !isWalkable(world, nest.x, nest.y)
    || !isWalkable(world, point.x, point.y)) return false;
  return point.x === nest.x && (point.y === nest.y
    || (world.simulationVersion >= 28 && point.y === nest.y - 1));
}

/** 新しい運搬だけ北の縁を優先する。実作業と出発時の帰路見積りで共有する。 */
export function nestBuildingPlan(world, from = world.character) {
  const nest = world.nest;
  if (!nest || !from || !isWalkable(world, nest.x, nest.y)
    || !isWalkable(world, from.x, from.y)) return null;
  const center = { x: nest.x, y: nest.y };
  const points = world.simulationVersion >= 28 ? [{ x: nest.x, y: nest.y - 1 }, center] : [center];
  for (const target of points) {
    if (!isNestBuildingPoint(world, target)) continue;
    const path = findPath(world, from, target);
    if (path !== null) return { target, path };
  }
  return null;
}
