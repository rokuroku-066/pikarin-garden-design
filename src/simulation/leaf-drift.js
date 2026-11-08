import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { materialProfile, mixMaterial } from './heritage.js';

export const LEAF_DRIFT_RATE = 0.004;
const DIRECTIONS = Object.freeze([
  Object.freeze({ name: 'east', dx: 1, dy: 0 }),
  Object.freeze({ name: 'west', dx: -1, dy: 0 }),
  Object.freeze({ name: 'north', dx: 0, dy: -1 }),
  Object.freeze({ name: 'south', dx: 0, dy: 1 }),
]);


export function leafDriftDirection(seed) {
  const index = hashString(`${seed}:leaf-drift`) % DIRECTIONS.length;
  return { index, ...DIRECTIONS[index] };
}

/** 更新開始時の在庫/空きを読み、同じ更新の流出による空きや隣接先の入荷を先取りしない。 */
export function planLeafDrift(world) {
  const direction = leafDriftDirection(world.config.seed), flows = [];
  const snapshot = world.tiles.map(tile => ({ terrain: tile.terrain, litter: tile.litter,
    mobility: clamp((0.7 - tile.moisture) / 0.5) * (1 - clamp(tile.puddle / 0.15))
      * (1 - 0.9 * tile.grass) ** 2 * (1 - 0.7 * tile.shade) }));
  if (world.simulationVersion < 39 && world.weather !== 'rain') for (let from = 0; from < snapshot.length; from++) {
    const source = snapshot[from];
    if (source.terrain !== 'land' || source.litter <= 0 || source.mobility <= 0) continue;
    const x = from % world.width, y = Math.floor(from / world.width);
    const nx = x + direction.dx, ny = y + direction.dy;
    if (nx < 0 || nx >= world.width || ny < 0 || ny >= world.height) {
      const amount = Math.min(source.litter, source.litter * LEAF_DRIFT_RATE * source.mobility);
      if (amount > 0) flows.push({ from, to: null, amount });
      continue;
    }
    const to = ny * world.width + nx, destination = snapshot[to];
    if (destination?.terrain !== 'land') continue;
    const amount = Math.min(source.litter, 1 - destination.litter,
      source.litter * LEAF_DRIFT_RATE * source.mobility);
    if (amount > 0) flows.push({ from, to, amount });
  }
  return { direction, rate: LEAF_DRIFT_RATE, flows, total: flows.reduce((sum, flow) => sum + flow.amount, 0),
    internalTotal: flows.filter(flow => flow.to !== null).reduce((sum, flow) => sum + flow.amount, 0),
    exportedTotal: flows.filter(flow => flow.to === null).reduce((sum, flow) => sum + flow.amount, 0),
    beforeLitter: snapshot.map(tile => tile.litter) };
}

/** 全フローを確定してから一括反映する。隣接先へ届いた葉は次回まで再輸送しない。 */
export function applyLeafDrift(world) {
  if (world.simulationVersion >= 39) return planLeafDrift(world);
  const plan = planLeafDrift(world), delta = new Float64Array(world.tiles.length);
  const profiles = world.simulationVersion >= 36 ? world.tiles.map(materialProfile) : null;
  const outgoing = profiles ? new Float64Array(world.tiles.length) : null;
  for (const { from, to, amount } of plan.flows) { delta[from] -= amount; if (to !== null) delta[to] += amount; }
  if (profiles) {
    for (const { from, amount } of plan.flows) outgoing[from] += amount;
    // 同時流出後に残る実量へ、更新前の隣接元の特徴を混ぜる。
    const retained = plan.beforeLitter.map((amount, index) => Math.max(0, amount - outgoing[index]));
    for (const { from, to, amount } of plan.flows) {
      if (to === null) continue;
      mixMaterial(world.tiles[to], 'leaf', amount, retained[to], profiles[from]);
      retained[to] += amount;
    }
  }
  for (let index = 0; index < delta.length; index++) {
    if (delta[index] !== 0) world.tiles[index].litter = clamp(plan.beforeLitter[index] + delta[index]);
  }
  return plan;
}
