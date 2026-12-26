import { surfaceWater } from './hydrology.js';

export const tileIndex = (world, x, y) => y * world.width + x;
export const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const fixtureAt = (world, point) => world.settlements?.find(site => !distance(site, point));

export function tileAt(world, x, y) {
  if (x < 0 || x >= world.width || y < 0 || y >= world.height) return null;
  return world.tiles[tileIndex(world, x, y)];
}

export function isWalkable(world, x, y) {
  return tileAt(world, x, y)?.terrain === 'land';
}

// 同点なら北・東・南・西の順で先に見つけた道を使う。
const directions = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }];

export function neighbors(world, x, y) {
  const points = [];
  for (const { dx, dy } of directions) {
    if (isWalkable(world, x + dx, y + dy)) points.push({ x: x + dx, y: y + dy });
  }
  return points;
}

export function reachableIndices(world, start) {
  const visited = new Set([tileIndex(world, start.x, start.y)]);
  const queue = [start];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const point = queue[cursor];
    for (const neighbor of neighbors(world, point.x, point.y)) {
      const index = tileIndex(world, neighbor.x, neighbor.y);
      if (!visited.has(index)) {
        visited.add(index);
        queue.push(neighbor);
      }
    }
  }
  return visited;
}

const less = (a, b) => a.priority < b.priority || (a.priority === b.priority && a.order < b.order);

// 二分ヒープの使用中の範囲は先頭からcount件。取り出した枠は次の追加で再利用する。
class PathSearch {
  constructor(size) {
    this.costs = new Float64Array(size);
    this.previous = new Int32Array(size);
    this.fragile = new Set();
    this.heap = [];
  }

  reset() {
    this.costs.fill(Infinity);
    this.previous.fill(-1);
    this.fragile.clear();
    this.count = 0;
    this.serial = 0;
  }

  push(index, cost, priority) {
    const heap = this.heap;
    let child = this.count++;
    const node = heap[child] ??= {};
    node.index = index;
    node.cost = cost;
    node.priority = priority;
    node.order = this.serial++;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!less(node, heap[parent])) break;
      heap[child] = heap[parent];
      child = parent;
    }
    heap[child] = node;
  }

  pop() {
    const heap = this.heap, first = heap[0], last = heap[--this.count];
    let parent = 0;
    for (;;) {
      let child = parent * 2 + 1;
      if (child >= this.count) break;
      if (child + 1 < this.count && less(heap[child + 1], heap[child])) child += 1;
      if (!less(heap[child], last)) break;
      heap[parent] = heap[child];
      parent = child;
    }
    heap[parent] = last;
    heap[this.count] = first;
    return first;
  }
}

// 数値の作業領域を一つだけ残す。探索中は貸し出さず、庭や返した経路への参照を持たない。
let spareSearch;

export function findPath(world, start, goal, { waterPenalty = 1 } = {}) {
  if (!isWalkable(world, goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [];
  const size = world.width * world.height;
  const search = spareSearch?.costs.length === size ? spareSearch : new PathSearch(size);
  spareSearch = null;
  try {
    search.reset();
    return searchPath(world, start, goal, waterPenalty, search);
  } finally {
    spareSearch = search;
  }
}

function searchPath(world, start, goal, waterPenalty, search) {
  const { costs, previous, fragile } = search;
  // 今いる場所から見える足場の差だけを使う。遠くの現在の水量は先読みしない。
  const radius = world.config?.personality === 'curious' ? 7 : 6;
  // 群れが同じ道を使い続けて弱らせた株には、見えている範囲で回り道をする。
  // 採食先などに向かう唯一の経路はふさがない。
  if (world.characters?.length > 1) {
    for (const bush of world.bushes) {
      if (bush.reserve < 0.25 && distance(start, bush) <= radius && tileAt(world, bush.x, bush.y).wear >= 0.4) {
        fragile.add(tileIndex(world, bush.x, bush.y));
      }
    }
  }
  let shallowest = 1;
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    if (Math.abs(dx) + Math.abs(dy) > radius) continue;
    const tile = tileAt(world, start.x + dx, start.y + dy);
    if (tile?.terrain === 'land') shallowest = Math.min(shallowest, surfaceWater(tile));
  }
  const puddleFloor = Math.max(0.2, shallowest);
  const startIndex = tileIndex(world, start.x, start.y);
  const goalIndex = tileIndex(world, goal.x, goal.y);
  costs[startIndex] = 0;
  search.push(startIndex, 0, 0);
  while (search.count) {
    // 次のpushで取り出した枠が上書きされる前に、値だけを読む。
    const { index: current, cost: currentCost } = search.pop();
    if (currentCost !== costs[current]) continue;
    if (current === goalIndex) {
      const result = [];
      for (let index = goalIndex; index !== startIndex; index = previous[index]) {
        result.push({ x: index % world.width, y: Math.floor(index / world.width) });
      }
      return result.reverse();
    }
    const x = current % world.width;
    const y = Math.floor(current / world.width);
    for (const { dx, dy } of directions) {
      const nx = x + dx, ny = y + dy;
      if (world.campfire?.x === nx && world.campfire.y === ny) continue;
      if (!isWalkable(world, nx, ny)) continue;
      const index = tileIndex(world, nx, ny);
      const tile = world.tiles[index];
      // 一様に濡れた地面では基本の費用を保ち、見える浅い足場には回り込める。
      // 水たまりは通行禁止にせず、計画済み経路もここでは変更しない。
      const groundCost = 0.75 + tile.grass * 0.45 - tile.wear * 0.25;
      const visible = Math.abs(start.x - nx) + Math.abs(start.y - ny) <= radius;
      const waterCost = visible ? Math.max(0, surfaceWater(tile) - puddleFloor) * waterPenalty : 0;
      const channel = visible ? world.landscape?.channels[index] : 0;
      const crossing = channel && tile.puddle > .05 ? channel * Math.min(1, tile.puddle * 4) * waterPenalty * 3 : 0;
      // 水量差がない場合は演算順を保ち、丸め誤差で同点経路を入れ替えない。
      const cost = currentCost + 0.75 + tile.grass * 0.45 - tile.wear * 0.25 + groundCost * waterCost
        + (fragile.has(index) ? 2 : 0) + crossing;
      if (cost >= costs[index]) continue;
      costs[index] = cost;
      previous[index] = current;
      const remaining = Math.abs(nx - goal.x) + Math.abs(ny - goal.y);
      search.push(index, cost, cost + remaining * 0.5);
    }
  }
  return null;
}
