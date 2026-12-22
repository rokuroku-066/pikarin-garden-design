import { clamp, TICKS_PER_DAY } from '../core/config.js';
import { hashString } from '../core/random.js';
import { recordEventAt } from './events.js';
import { neighbors, tileAt, tileIndex } from './spatial.js';
import { updateBuriedFruit, validSquirrelTrip } from './squirrels.js';

export const CREEK_DEPTH = .22;
export const TREE_ROOTS = 3, BUSH_ROOTS = 4;
const kinds = 5;
const soilWidth = world => Math.ceil(world.width / 6);
const soilSize = world => soilWidth(world) * Math.ceil(world.height / 6) * kinds;
const soilIndex = (world, p) => (Math.floor(p.y / 6) * soilWidth(world) + Math.floor(p.x / 6)) * kinds;
const atIndex = (world, i) => ({ x: i % world.width, y: Math.floor(i / world.width) });

export function initializeLandscape(world) {
  if (world.simulationVersion >= 64) world.landscape = {
    channels: Array(world.tiles.length).fill(0), deficits: Array(soilSize(world)).fill(0),
    patches: [], carry: null, buried: [], lastCreek: null,
  };
}

// 踏み跡がない場所より道の水面が低くなる。浸食前の地面の起伏は不変。
function level(tile, index, depth) {
  const rise = (Math.imul(index + 1, 2654435761) >>> 0) / 4294967296 * .06;
  return tile.puddle + rise - tile.wear * .18 - depth * .22;
}

function erodePaths(world) {
  const { width, tiles, landscape: { channels } } = world;
  const beds = new Set(world.nests.map(n => tileIndex(world, n.x, n.y)));
  const flow = new Float64Array(tiles.length), erosion = new Float64Array(tiles.length);
  function exchange(a, b) {
    const first = tiles[a], second = tiles[b];
    if (second.terrain !== 'land' || (!first.puddle && !second.puddle)
      || (first.wear < .2 && second.wear < .2 && !channels[a] && !channels[b])) return;
    const slope = level(first, a, channels[a]) - level(second, b, channels[b]);
    const from = slope > 0 ? a : b, to = slope > 0 ? b : a;
    if (beds.has(to)) return;
    // 最大四方向への流出と流入を個別に制限し、全辺で同じ時点の水量を使う。
    const amount = Math.min(Math.abs(slope) * .16, tiles[from].puddle / 4, (1 - tiles[to].puddle) / 4);
    flow[from] -= amount;
    flow[to] += amount;
    erosion[from] += amount;
    erosion[to] += amount;
  }
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].terrain !== 'land') continue;
    if (i % width + 1 < width) exchange(i, i + 1);
    if (i + width < tiles.length) exchange(i, i + width);
  }
  let first = null;
  for (let i = 0; i < tiles.length; i++) {
    if (!erosion[i] && !channels[i]) continue;
    const tile = tiles[i], depth = channels[i];
    tile.puddle = clamp(tile.puddle + flow[i]);
    const cut = tile.wear >= .35 && !beds.has(i) ? erosion[i] * tile.wear * tile.wear * .12 : 0;
    channels[i] = clamp(depth + cut - .0005 - tile.grass * .003);
    if (depth < CREEK_DEPTH && channels[i] >= CREEK_DEPTH && tile.puddle > .05) first ??= atIndex(world, i);
  }
  if (first && (world.landscape.lastCreek === null || world.tick - world.landscape.lastCreek >= TICKS_PER_DAY)) {
    recordEventAt(world, 'creek', '足跡に水が集まり、道に小川ができた。', first);
    world.landscape.lastCreek = world.tick;
  }
}

// 6マス四方で共用する養分を種類ごとに分け、境界を越える隣の根も一部数える。
function updateRoots(world) {
  const { deficits } = world.landscape;
  const demand = new Float64Array(deficits.length);
  function draw(point, kind, mass) {
    const i = soilIndex(world, point) + kind;
    demand[i] += mass;
    const dx = point.x % 6 < 3 ? -1 : 1, dy = point.y % 6 < 3 ? -1 : 1;
    if (point.x + 3 * dx >= 0 && point.x + 3 * dx < world.width) demand[i + dx * kinds] += mass * .25;
    if (point.y + 3 * dy >= 0 && point.y + 3 * dy < world.height) {
      demand[i + dy * soilWidth(world) * kinds] += mass * .25;
    }
  }
  for (const t of world.trees) draw(t, TREE_ROOTS, t.growth * (.6 + t.vitality * .4));
  for (const b of world.bushes) draw(b, BUSH_ROOTS, b.growth);
  for (const f of world.flowers) draw(f, f.kind, .6 + .4 * f.vitality);
  for (let i = 0; i < deficits.length; i++) {
    const threshold = i % kinds === TREE_ROOTS ? 1.25 : 1.5;
    deficits[i] = clamp(deficits[i] + .006 * (demand[i] - threshold) - deficits[i] * .006);
  }
}

export function rootDeficit(world, p, kind) {
  return world.simulationVersion >= 64 ? world.landscape?.deficits[soilIndex(world, p) + kind] ?? 0 : 0;
}

// 養分を使い込んだ木立では、余った実が転がる先を同じ方向の林縁まで探す。
export function forestEdge(world, tree, point) {
  if (rootDeficit(world, tree, TREE_ROOTS) <= .4) return point;
  const dx = point.x - tree.x, dy = point.y - tree.y;
  const length = Math.abs(dx) + Math.abs(dy);
  if (!length) return point;
  for (let step = 1; step <= 7; step++) {
    const x = tree.x + Math.round(step * dx / length), y = tree.y + Math.round(step * dy / length);
    const tile = tileAt(world, x, y);
    if (tile?.terrain !== 'land') break;
    if (step < 4 || tile.shade > .35 || tile.wear >= .3 || tile.fertility <= .24) continue;
    if (rootDeficit(world, { x, y }, TREE_ROOTS) < .4
      && world.trees.every(other => Math.abs(other.x - x) + Math.abs(other.y - y) >= 4)) return { x, y };
  }
  return point;
}

function colonize(world) {
  const occupied = new Set(world.landscape.patches.map(p => p.index));
  const wood = new Set(world.deadwood.map(w => tileIndex(world, w.x, w.y)));
  const salt = hashString(world.config.seed);
  let first = null;
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i];
    if (tile.terrain !== 'land' || tile.wear > .2 || occupied.has(i)) continue;
    if (tile.moisture >= .48 && tile.twigs >= .13 && (tile.shade >= .2 && i % 4 === 0 || wood.has(i))) {
      world.landscape.patches.push({ index: i, kind: 'mushroom' });
      first ??= atIndex(world, i);
    } else if (tile.grass > .43 && tile.puddle > .05 && (Math.imul(i ^ salt, 2654435761) >>> 0) % 41 === 0) {
      world.landscape.patches.push({ index: i, kind: 'grass', water: 0 });
    }
  }
  if (first) recordEventAt(world, 'mushroom', '湿った枝にキノコが生えた。', first);
}

function growPatches(world) {
  world.landscape.patches = world.landscape.patches.filter(p => {
    const tile = world.tiles[p.index];
    const grass = p.kind === 'grass';
    const gone = tile.wear >= .45 || (grass ? tile.grass < .2 : tile.moisture < .35 || !tile.twigs);
    if (gone) {
      if (grass) tile.moisture = clamp(tile.moisture + p.water);
      return false;
    }
    if (grass) {
      const collected = Math.min(.012, tile.puddle, 1 - p.water);
      p.water += collected;
      tile.puddle -= collected;
      if (!p.water || tile.puddle > .01) return true;
    }
    const { x, y } = atIndex(world, p.index);
    const area = [tile, ...neighbors(world, x, y).map(n => tileAt(world, n.x, n.y))];
    if (grass) {
      const dry = area.filter(t => t.moisture < .48);
      if (!dry.length) return true;
      const released = Math.min(p.water, .016);
      p.water -= released;
      for (const t of dry) t.moisture += released / dry.length;
    } else {
      const consumed = Math.min(.0015, tile.twigs);
      tile.twigs -= consumed;
      for (const t of area) t.fertility = clamp(t.fertility + consumed * .55 / area.length);
    }
    return true;
  });
}

export function updateLandscape(world) {
  if (!(world.simulationVersion >= 64)) return;
  erodePaths(world);
  if (world.tick % 200 === 0) {
    updateRoots(world);
    colonize(world);
  }
  growPatches(world);
  updateBuriedFruit(world);
}

export function landscapeDetail(world, point) {
  if (!(world.simulationVersion >= 64)) return '';
  const { channels, patches, buried } = world.landscape;
  const i = tileIndex(world, point.x, point.y), tile = world.tiles[i];
  if (tile?.terrain !== 'land') return '';
  const detail = [];
  if (channels[i] >= CREEK_DEPTH) detail.push(tile.puddle > .05 ? '道にできた小川' : '小川の跡');
  const patch = patches.find(p => p.index === i);
  if (patch) detail.push(patch.kind === 'grass' ? '保水草の蓄え ' + Math.round(patch.water * 100) + '％'
    : 'キノコが小枝を土に還しています');
  if (buried.some(p => p.x === point.x && p.y === point.y)) detail.push('リスの隠した木の実');
  if (world.seeds.some(s => s.buriedAt !== undefined && s.x === point.x && s.y === point.y)) {
    detail.push('リスの木の実から残った種');
  }
  const low = ['乾いた土を好む小花', 'ほどよい湿りを好む小花', '湿った土を好む小花', '果樹', '茂み']
    .filter((_, kind) => rootDeficit(world, point, kind) > .5);
  if (low.length) detail.push(low.join('・') + 'の養分が少なめ');
  return detail.join(' ／ ');
}

export function validLandscape(world) {
  if (!(world.simulationVersion >= 64)) return true;
  if (!world.landscape) return false;
  const { channels, deficits, patches, lastCreek } = world.landscape;
  const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
  return (lastCreek === null || Number.isSafeInteger(lastCreek) && lastCreek >= 0 && lastCreek <= world.tick)
    && Array.isArray(channels) && channels.length === world.tiles.length
    && channels.every((n, i) => fraction(n) && (!n || world.tiles[i].terrain === 'land'))
    && Array.isArray(deficits) && deficits.length === soilSize(world) && deficits.every(fraction)
    && Array.isArray(patches) && patches.length <= world.tiles.length
    && patches.every(p => Number.isSafeInteger(p?.index) && world.tiles[p.index]?.terrain === 'land'
      && (p.kind === 'grass' ? fraction(p.water) : p.kind === 'mushroom' && p.water === undefined))
    && new Set(patches.map(p => p.index)).size === patches.length && validSquirrelTrip(world);
}
