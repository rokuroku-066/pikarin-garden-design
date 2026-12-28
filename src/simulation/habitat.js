import { clamp, TICKS_PER_DAY } from '../core/config.js';
import { ADULT_AGE, ELDER_AGE } from './actors.js';
import { distance, neighbors, reachableIndices, tileAt, tileIndex } from './spatial.js';
import { homeObservationRadius } from './homes.js';
import { surfaceWater } from './hydrology.js';

export const MEALS_PER_DAY = 2;

// 採取に向かっている実を木と貯蔵から先に除く。手元の実は既に在庫に含まれない。
export function foodSources(world) {
  const land = reachableIndices(world, world.character ?? world.nest);
  const sources = new Map();
  function add(point, amount) {
    const key = tileIndex(world, point.x, point.y);
    if (!land.has(key) || !amount) return;
    sources.set(key, { point, stock: (sources.get(key)?.stock ?? 0) + amount });
  }
  for (const tree of world.trees) {
    if (tree.growth >= 0.8) add(tree, Math.floor(tree.fruit));
  }
  for (const cache of world.foodCaches) add(cache, cache.fruits.length);
  for (const { character: c } of world.characters) {
    if (['forage', 'retrieveFruit', 'stockForage'].includes(c.intent) && c.target && !c.carrying) {
      const source = sources.get(tileIndex(world, c.target.x, c.target.y));
      if (source?.stock) source.stock--;
    }
  }
  return [...sources.values()];
}

export function reserve(world) {
  const samples = world.population.samples;
  const current = samples.at(-1).stock;
  const average = samples.reduce((sum, item) => sum + item.stock, 0) / samples.length;
  const decline = Math.max(0, samples[0].stock - current);
  return Math.min(average, current) - decline * 0.5;
}

// 見渡せる距離を単位に往復の負担を見積もる。
function foodAccess(world) {
  const radius = homeObservationRadius(world);
  return (home, point) => radius / Math.max(radius, distance(home, point));
}

// 同じ実を複数の家で重複して数えない。
export function nearbyStock(world, nest, sources, homes = world.nests) {
  const access = foodAccess(world);
  let food = 0;
  for (const { point, stock } of sources) {
    const total = homes.reduce((sum, home) => sum + access(home, point), 0);
    food += stock * access(nest, point) / Math.max(1, total);
  }
  return food;
}

// 庭の両端に余っている実を、一軒の新居からすべて採れるとは限らない。
function bestSurplus(world, sources) {
  const access = foodAccess(world);
  const surplus = [];
  for (const { point, stock } of sources) {
    const used = world.nests.reduce((sum, home) => sum + access(home, point), 0);
    if (stock && used < 1) surplus.push({ point, stock: stock * (1 - used) });
  }
  let best = 0;
  for (const center of surplus) {
    const food = surplus.reduce((sum, s) => sum + s.stock * access(center.point, s.point), 0);
    best = Math.max(best, food);
  }
  return best;
}

// 枝と葉を重ねて敷いた分だけ、たまった雨水の上で休める。浅瀬の水はそのまま。
export function floorWater(world, nest) {
  const tile = tileAt(world, nest.x, nest.y);
  const layers = Math.max(0, Math.min(nest.leaves - nest.furnishings.roof - nest.furnishings.decor, nest.twigs));
  return Math.max(tile.shallow, tile.puddle / (1 + layers));
}

// 成体として休養を終えた二人が、そろって老体になる前に過ごせる最長の期間。
export function breedingWindow(world, members) {
  let longest = 0;
  for (const [i, a] of members.entries()) {
    for (let j = i + 1; j < members.length; j++) {
      const b = members[j];
      const ready = Math.max(0, ADULT_AGE - Math.min(a.ageTicks, b.ageTicks),
        Math.max(a.restUntil, b.restUntil) - world.tick);
      const end = ELDER_AGE - Math.max(a.ageTicks, b.ageTicks);
      longest = Math.max(longest, end - ready);
    }
  }
  return longest;
}

// 子が成体になるまで、今の家の分を残しても、まだ通いにくい実で新たな親子が暮らせるか。
export function foragingGrounds(world, sources) {
  const supply = new Map();
  let near = 0;
  let beds = 0;
  for (const nest of world.nests) {
    const local = nearbyStock(world, nest, sources);
    supply.set(nest.id, local);
    near += local;
    beds += neighbors(world, nest.x, nest.y).length;
  }
  if (world.characters.length < beds || world.groups.some(g => g.split)) return { supply, expansion: 0 };
  // 新居で見込める実りを今の一軒あたりと比較。寝床が増えて採食圏が重なるほど余りは減る。
  const distant = sources.reduce((sum, s) => sum + s.stock, 0) - near;
  if (distant * world.nests.length < near) return { supply, expansion: 0 };
  const meals = MEALS_PER_DAY * ADULT_AGE / TICKS_PER_DAY;
  const local = world.nests.length > 1 ? bestSurplus(world, sources) : distant;
  const spare = Math.min(local, reserve(world) - world.characters.length * meals);
  // 新居に移る二人の分を残して、子一人の成長にどれだけ充てられるか。
  const food = clamp(spare / meals - 2);
  if (!food) return { supply, expansion: food };
  // 一日に一度の受け入れ機会を、今いる住人の世代交代と新居の両方で使う。
  const turnover = world.characters.reduce((sum, a) => sum + TICKS_PER_DAY / a.lifespan, 0);
  const opportunities = (1 - turnover) * ELDER_AGE / TICKS_PER_DAY;
  return { supply, expansion: food * clamp(opportunities - 1) };
}

export function nursery(world, nest, members, grounds, { preparing = false, reserved } = {}) {
  const edge = neighbors(world, nest.x, nest.y);
  const water = floorWater(world, nest);
  // 雨の間は乾いた場所を選ぶ。降っていないときだけ誕生までに水が引く余地を見込む。
  const limit = preparing && world.weather !== 'rain' ? 0.46 : 0.45;
  const available = p => !reserved || !distance(p, reserved);
  const spot = edge.find(p => available(p) && surfaceWater(tileAt(world, p.x, p.y)) < limit)
    ?? (available(nest) && water < limit ? nest : null);
  if (!spot || water >= 0.55) return null;

  // 中央は共同の敷面。縁に沿って眠る分と、子が育つまで同居する期間を比べる。
  const load = members.reduce((sum, a) => sum + clamp((a.lifespan - a.ageTicks) / ADULT_AGE), 0);
  const room = edge.length - load;
  const sharing = grounds.expansion * nest.comfort;
  const bedding = clamp(nest.comfort + Math.min(nest.leaves, nest.twigs));
  const shelter = clamp(1 - water + nest.comfort) * bedding * clamp(edge.length - members.length + sharing);
  const food = clamp(grounds.supply.get(nest.id) / ((members.length + 1) * MEALS_PER_DAY));
  return { spot, room, support: food * shelter };
}
