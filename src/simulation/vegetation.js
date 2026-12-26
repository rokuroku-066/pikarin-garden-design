import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { distance, tileIndex } from './spatial.js';

// 池の中心や半径を仮定せず、実際の水面から周囲の土へ届く湿りを求める。
function pondDistances({ tiles, width, height }) {
  const distances = new Float64Array(tiles.length).fill(4);
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].terrain !== 'water') continue;
    const x = i % width, y = Math.floor(i / width);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const j = i + dy * width + dx;
      distances[j] = Math.min(distances[j], Math.sqrt(dx * dx + dy * dy));
    }
  }
  return distances;
}

// 土地の水持ちは庭を通して一定。地図の拡張・保存からの再開では新しい地形配列から作り直す。
const maps = new WeakMap();
export function vegetationMap(world) {
  const { tiles, width, config } = world;
  const cached = maps.get(tiles);
  if (cached && cached.width === width && cached.seed === config.seed && cached.climate === config.climate
    && cached.terrain === config.terrain && tiles.length === cached.sites.length
    && tiles.every((t, i) => (t.terrain === 'water') === (cached.sites[i].zone === 'water'))) return cached.sites;
  const distances = pondDistances(world);
  // 長い起伏に短い起伏を重ねる。たねで尾根の向きと位置を変え、隣のマスとは連続させる。
  const phase = key => hashString(`${config.seed}:soil:${key}`) / 4294967296 * 2 * Math.PI;
  const angle = phase('angle'), cos = Math.cos(angle), sin = Math.sin(angle);
  const a = phase('ridge'), b = phase('valley'), c = phase('slope');
  const forest = config.terrain === 'grove' ? .08 : .28;
  const sites = tiles.map((tile, i) => {
    if (tile.terrain === 'water') return { zone: 'water', moisture: 0, soil: 0 };
    const x = i % width, y = Math.floor(i / width);
    const u = x * cos - y * sin, v = y * cos + x * sin;
    const soil = .45 * Math.sin(.31 * u + a) + .36 * Math.sin(.26 * v + b)
      + .19 * Math.sin(.53 * u + .44 * v + c);
    const pond = (4 - distances[i]) / 3;
    const retention = soil * (1 - pond) + pond;
    const zone = distances[i] <= Math.sqrt(5) ? 'shore'
      : retention > forest ? 'grove' : retention < -.27 ? 'dry' : 'meadow';
    const moisture = .22 * pond + soil * (config.climate === 'dry' ? .08 : .17) * (1 - pond);
    return { zone, soil: retention, moisture };
  });
  maps.set(tiles, { sites, width, seed: config.seed, climate: config.climate, terrain: config.terrain });
  return sites;
}

export function initialMoisture(climate, variation) {
  return { mild: .47, dry: .32, wet: .6 }[climate] + variation * .05;
}

export function shapeSoil(tile, site) {
  if (tile.terrain !== 'land') return;
  tile.moisture = clamp(tile.moisture + site.moisture);
  tile.fertility = clamp(tile.fertility * (1 + site.moisture));
  tile.grass = clamp(tile.grass * (1 + 2 * site.moisture));
}

// 乾き・ほどよい湿り・湿地。小花と茂みの適水分 .34、.52、.68 の中間で分ける。
export const plantKind = moisture => moisture < .43 ? 0 : moisture < .6 ? 1 : 2;

// 家系番号の余りと樹形の対応は、既存の木とその子孫にも共通。
export const TREE_FORMS = Object.freeze(['apple', 'zelkova', 'birch', 'willow', 'yew', 'oak', 'rowan']);
export const treeForm = tree => TREE_FORMS[tree.heritage.family % TREE_FORMS.length];

export function nativeTreeForm(world, point) {
  const i = tileIndex(world, point.x, point.y);
  const site = vegetationMap(world)[i];
  if (site.zone === 'shore') return world.tiles[i].shore ? 'willow' : 'zelkova';
  if (site.zone === 'grove') return site.soil > .55 ? 'yew' : 'oak';
  if (site.zone === 'dry') return site.soil < -.55 ? 'rowan' : 'birch';
  return 'apple';
}

// 林には木立を、水辺には岸から少し離れた場所にも木を残す。草地は一部だけを使う。
export function initialTreeSites(world, count) {
  const sites = vegetationMap(world);
  const candidates = [];
  for (let y = 2; y < world.height - 2; y++) for (let x = 2; x < world.width - 2; x++) {
    const i = tileIndex(world, x, y), tile = world.tiles[i], point = { x, y };
    if (tile.terrain !== 'land' || distance(point, world.nest) < 4) continue;
    const site = sites[i];
    const score = tile.fertility - Math.abs(tile.moisture - .58) * .5 + Math.abs(site.soil) * .32;
    candidates.push({ point, zone: site.zone, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  const trees = [{ x: 11, y: 13 }];
  const order = ['grove', 'shore', 'grove', 'dry', 'grove', 'meadow', 'shore', 'grove'];
  while (trees.length < count) {
    const preferred = order[(trees.length - 1) % order.length];
    const free = candidate => trees.every(tree => distance(candidate.point, tree) >= 4);
    const site = candidates.find(c => c.zone === preferred && free(c)) ?? candidates.find(free);
    if (!site) break;
    trees.push(site.point);
  }
  return trees;
}
