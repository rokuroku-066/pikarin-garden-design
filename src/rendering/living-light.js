import { GLOWING } from '../simulation/living-light.js';

// 画面外も含めた草の連なりを先に求める。強い光から幅優先で枝分かれさせる。
export function nightPaths({ tiles, width }) {
  const paths = new Map();
  for (let i = 0; i < tiles.length; i++) {
    const { lightGrass, flowerGlow, legacyGlow } = tiles[i];
    if (!(lightGrass?.strength >= GLOWING)) continue;
    const point = { power: lightGrass.strength + (flowerGlow?.strength ?? 0) + (legacyGlow?.strength ?? 0),
      neighbors: [], depth: -1 };
    paths.set(i, point);
    const connect = (other, dx, dy) => {
      if (!other) return;
      point.neighbors.push({ next: other, dx, dy });
      other.neighbors.push({ next: point, dx: -dx, dy: -dy });
    };
    if (i % width) connect(paths.get(i - 1), -1, 0);
    connect(paths.get(i - width), 0, -1);
  }
  for (const start of [...paths.values()].sort((a, b) => b.power - a.power)) {
    if (start.depth >= 0) continue;
    start.depth = 0;
    const queue = [start];
    for (const point of queue) {
      for (const { next } of point.neighbors) {
        if (next.depth >= 0) continue;
        next.depth = point.depth + 1;
        queue.push(next);
      }
    }
  }
  return paths;
}
