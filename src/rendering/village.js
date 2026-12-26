import { distance, tileAt, tileIndex } from '../simulation/spatial.js';
import { groupMarks } from './group-map.js';
import { PATH_WEAR } from './path-clover.js';

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const reach = 24;

// 到着した向きを逆にたどり、各マスがどの辺で道と接するかを4ビットで残す。
function trace(paths, incoming, start, end, width) {
  for (let i = end; i !== start;) {
    const dir = incoming[i], [dx, dy] = directions[dir];
    paths[i] |= 1 << (dir ^ 2);
    i -= dx + dy * width;
    paths[i] |= 1 << dir;
  }
}

// 枝道には普通の土を残す。歩行の経路探索とは独立に、今もつながる道だけをたどる。
function connect(world, sites) {
  const { width, tiles } = world;
  const paths = new Uint8Array(tiles.length);
  const incoming = new Int8Array(tiles.length), queue = new Int32Array(tiles.length);
  const older = new Set();
  for (const site of sites) {
    const start = tileIndex(world, site.x, site.y);
    const home = tileIndex(world, site.home.x, site.home.y);
    incoming.fill(-1);
    incoming[start] = 4;
    queue[0] = start;
    let first = 0, end = 1, toHome = false, toOther = !older.size;
    for (let steps = 0; steps < reach && first < end && !(toHome && toOther); steps++) {
      const limit = end;
      while (first < limit) {
        const at = queue[first++], x = at % width, y = Math.floor(at / width);
        for (let dir = 0; dir < directions.length; dir++) {
          const [dx, dy] = directions[dir];
          const cell = tileAt(world, x + dx, y + dy);
          if (cell?.terrain !== 'land') continue;
          const next = at + dx + dy * width;
          if (incoming[next] !== -1) continue;
          incoming[next] = dir;
          if (cell.wear > PATH_WEAR) queue[end++] = next;
          // 建物と寝床の下だけは踏み跡が薄れても、直前まで敷石を描く。
          if (next !== home && (toOther || !older.has(next))) continue;
          if (next === home) toHome = true;
          else toOther = true;
          trace(paths, incoming, start, next, width);
        }
      }
    }
    older.add(start);
  }
  return paths;
}

export function villageFeatures(world) {
  if (!world.settlements.length) return;
  const sites = world.settlements.filter(s => s.parts.length === 4)
    .sort((a, b) => a.parts[3].tick - b.parts[3].tick || a.groupId - b.groupId);
  if (!sites.length) return;
  const paths = connect(world, sites);
  const marks = groupMarks(world.groups);
  const features = new Map();
  for (const site of sites) {
    const color = marks.get(site.groupId)?.color ?? '#fff3a6';
    const depth = Math.min(2, site.renovations?.length ?? 0);
    for (let row = 1; row <= 2; row++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = site.x + dx, y = site.y + row;
        if (!tileAt(world, x, y)) continue;
        const i = tileIndex(world, x, y);
        if (Math.abs(dx) < 2) features.set(i, { square: true, flag: !dx && row === 1 && color });
        else if (row <= depth && !paths[i] && !features.has(i)) features.set(i, { color });
      }
    }
  }
  for (const flower of world.flowers ?? []) {
    if (flower.phase !== 'bloom' || !sites.some(s => distance(s, flower) <= 4 || distance(s.home, flower) <= 4)) continue;
    features.set(tileIndex(world, flower.x, flower.y), { color: flower.heritage.color, flower: true });
  }
  return { features, paths };
}
