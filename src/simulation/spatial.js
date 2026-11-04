export const tileIndex = (world, x, y) => y * world.width + x;
export const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function tileAt(world, x, y) {
  if (x < 0 || x >= world.width || y < 0 || y >= world.height) return null;
  return world.tiles[tileIndex(world, x, y)];
}

export function isWalkable(world, x, y) {
  return tileAt(world, x, y)?.terrain === 'land';
}

export function neighbors(world, x, y) {
  return [{ x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }, { x: x - 1, y }]
    .filter(point => isWalkable(world, point.x, point.y));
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

// 小さな二分ヒープを用いた A*。道の費用を低くし、既存経路への緩やかな選好を作る。
export function findPath(world, start, goal) {
  if (!isWalkable(world, goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [];
  const size = world.width * world.height;
  const costs = new Float64Array(size).fill(Infinity);
  const previous = new Int32Array(size).fill(-1);
  const startIndex = tileIndex(world, start.x, start.y);
  const goalIndex = tileIndex(world, goal.x, goal.y);
  const heap = [];
  let serial = 0;
  const less = (a, b) => a.priority < b.priority || (a.priority === b.priority && a.order < b.order);
  const push = node => {
    heap.push(node);
    let child = heap.length - 1;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!less(heap[child], heap[parent])) break;
      [heap[parent], heap[child]] = [heap[child], heap[parent]];
      child = parent;
    }
  };
  const pop = () => {
    const first = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let parent = 0;
      for (;;) {
        let child = parent * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && less(heap[child + 1], heap[child])) child += 1;
        if (!less(heap[child], heap[parent])) break;
        [heap[parent], heap[child]] = [heap[child], heap[parent]];
        parent = child;
      }
    }
    return first;
  };
  costs[startIndex] = 0;
  push({ index: startIndex, cost: 0, priority: 0, order: serial++ });
  while (heap.length) {
    const current = pop();
    if (current.cost !== costs[current.index]) continue;
    if (current.index === goalIndex) {
      const result = [];
      for (let index = goalIndex; index !== startIndex; index = previous[index]) {
        result.push({ x: index % world.width, y: Math.floor(index / world.width) });
      }
      return result.reverse();
    }
    const x = current.index % world.width;
    const y = Math.floor(current.index / world.width);
    for (const point of neighbors(world, x, y)) {
      const index = tileIndex(world, point.x, point.y);
      const tile = world.tiles[index];
      const cost = current.cost + 0.75 + tile.grass * 0.45 - tile.wear * 0.25;
      if (cost >= costs[index]) continue;
      costs[index] = cost;
      previous[index] = current.index;
      push({ index, cost, priority: cost + distance(point, goal) * 0.5, order: serial++ });
    }
  }
  return null;
}
