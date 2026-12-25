import { petalColor } from '../core/color.js';
import { distance, tileAt, tileIndex } from '../simulation/spatial.js';
import { groupMarks } from './group-map.js';
import { PATH_WEAR } from './path-clover.js';
import { hash } from './pixels.js';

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

function box(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function lane(ctx, x, y, tile, mask, wear, seed) {
  const half = tile / 2, radius = Math.round(half * (.35 + .35 * wear));
  const cx = x + half, cy = y + half;
  for (let i = 0; i < directions.length; i++) {
    if (!(mask & (1 << i))) continue;
    const [dx, dy] = directions[i];
    const left = dx ? cx + Math.min(dx, 0) * half : cx - radius;
    const top = dy ? cy + Math.min(dy, 0) * half : cy - radius;
    box(ctx, '#a88055', left, top, dx ? half : radius * 2, dy ? half : radius * 2);
    box(ctx, '#dba967', left + Math.abs(dy), top + Math.abs(dx),
      dx ? half : radius * 2 - 2, dy ? half : radius * 2 - 2);
  }
  const left = cx - radius, top = cy - radius + (seed & 1);
  box(ctx, '#875f44', left, top + 1, radius * 2, radius * 2 - 1);
  box(ctx, '#f1d295', left, top + 1, radius * 2, radius * 2 - 2);
  box(ctx, '#fff1c0', left + 1, top, radius * 2 - 2, 1);
  box(ctx, '#d9ae75', left + radius * 2 - 1, top + radius * 2 - 2, 1, 1);
}

function square(ctx, x, y, tile, flag) {
  box(ctx, '#a57c56', x, y, tile, tile);
  const half = tile / 2;
  for (let i = 0; i < 2; i++) {
    box(ctx, i ? '#dcaa71' : '#e5bb85', x, y + i * half, tile, half - 1);
    box(ctx, '#f9d496', x, y + i * half, tile, 1);
    box(ctx, '#a57c56', x + (i ? half : 0), y + i * half, 1, half - 1);
  }
  if (flag) {
    const cx = x + half, cy = y + half;
    for (let i = -3; i <= 3; i++) {
      const w = 3 - Math.abs(i);
      box(ctx, '#79533d', cx - w, cy + i, 2 * w + 1, 1);
      if (w) box(ctx, flag, cx - w + 1, cy + i, 2 * w - 1, 1);
    }
  }
}

function rail(ctx, x, y, tile, color, flower) {
  const base = y + tile - 1, rise = flower ? 3 : tile - 2;
  const post = flower ? 3 : 4;
  const plank = flower ? base - 2 : base - rise + 2;
  box(ctx, '#69432e', x, plank, tile, 3);
  box(ctx, '#ce884c', x, plank, tile, 1);
  if (!flower) {
    box(ctx, '#69432e', x, base - 3, tile, 2);
    box(ctx, '#ce884c', x, base - 3, tile, 1);
  }
  for (const dx of [0, tile - post]) {
    box(ctx, '#623e2c', x + dx, base - rise, post, rise + 1);
    box(ctx, '#eda962', x + dx + 1, base - rise + 1, post - 2, rise - 1);
    box(ctx, color, x + dx + 1, base - rise, post - 2, 1);
  }
}

// 描画一回ぶんの配置。草木・水・足跡・積雪はこの上から各マス本来の状態で描く。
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
    features.set(tileIndex(world, flower.x, flower.y), { color: petalColor(flower), flower: true });
  }
  return { features, paths };
}

export function villageGround(world) {
  const village = villageFeatures(world);
  if (!village) return;
  const { paths, features } = village;
  return (ctx, x, y, tile) => {
    const i = tileIndex(world, x, y), mask = paths[i], feature = features.get(i);
    if (!mask && !feature) return;
    const cell = world.tiles[i];
    if (cell.terrain !== 'land' || cell.shallow > 0) return;
    const px = x * tile, py = y * tile;
    if (feature?.square) square(ctx, px, py, tile, feature.flag);
    else if (feature) rail(ctx, px, py, tile, feature.color, feature.flower);
    else if (cell.wear > PATH_WEAR) lane(ctx, px, py, tile, mask, cell.wear, hash(x, y));
  };
}
