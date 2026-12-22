import { clamp, ENVIRONMENT_INTERVAL } from '../core/config.js';
import { FLOWER_COLORS, flowerColorName, flowerHue, seedColor } from '../core/color.js';
import { hashString } from '../core/random.js';
import { favoriteFlower } from '../character/flower-memory.js';
import { recordEventAt } from './events.js';
import { validColor } from './flower-glow.js';
import { traitValue } from './heritage.js';
import { distance, tileAt } from './spatial.js';
import { daylight, seasonInfo } from './time.js';

const COLUMNS = 3, ROWS = 2;
const HERON_STAY = 500;
const directions = [[0, -1], [1, 0], [-1, 0], [0, 1]];
const colors = Object.keys(FLOWER_COLORS);
const region = (world, p) => Math.floor(p.x * COLUMNS / world.width) + COLUMNS * Math.floor(p.y * ROWS / world.height);
const patchAt = (world, p) => world.coevolution.patches[region(world, p)];

export function initializeCoevolution(world) {
  const patches = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const h = hashString(world.config.seed + ':meadow:' + i);
    return { color: colors[h % colors.length], spread: ((h >>> 8) % 101) / 100, visits: 0, midges: 0, feeding: 0 };
  });
  world.coevolution = { patches, visitor: null, heron: null };
}

// 花色は色相環の近さで比べる。実際に眺めた一輪だけが本人と同居する仲間に影響する。
function similarity(a, b) {
  const gap = Math.abs(flowerHue(a) - flowerHue(b));
  return clamp(1 - Math.min(gap, 6 - gap) / 1.5);
}

export function flowerPreference(world, plant) {
  const color = plant.heritage?.color;
  if (!(world.simulationVersion >= 64) || !color) return 0;
  const self = world.actor ?? world.characters[0];
  if (!self) return 0;
  let own = 0, others = 0, count = 0;
  for (const actor of world.characters) {
    if (actor.groupId !== self.groupId) continue;
    const favorite = favoriteFlower(actor);
    if (!favorite) continue;
    const score = similarity(color, favorite.color);
    if (actor === self) own = score;
    else { others += score; count++; }
  }
  return .7 * own + (count ? .3 * others / count : 0);
}

// 飛来は一度に一匹。目印の花の地区で前に蜜を得た蝶の特徴を、個体差を加えて引き継ぐ。
export function inheritPreference(world, id, anchor) {
  const patch = patchAt(world, anchor);
  const variation = hashString(world.config.seed + ':wings:' + id);
  world.coevolution.visitor = { id,
    color: seedColor(patch.color, null, 0, ((variation % 61) - 30) / 100, []),
    spread: clamp(patch.spread + ((variation >>> 8) % 31 - 15) / 100) };
}

const cluster = flower => flower.vitality * (.5 + .5 * traitValue(flower, 'flowerCluster'));
function nectar(patch, visitor, flower) {
  const affinity = similarity(visitor.color, flower.heritage.color);
  const fit = 1 - Math.abs(visitor.spread - traitValue(flower, 'branchSpread'));
  return cluster(flower) * (.2 + .4 * affinity + .4 * fit) / (1 + .6 * patch.midges);
}

export function butterflyInterest(world, butterfly, flower) {
  const visitor = world.coevolution?.visitor;
  if (!visitor || visitor.id !== butterfly.id || !flower.heritage?.color) return 1;
  return 1 + 2 * nectar(patchAt(world, flower), visitor, flower);
}

// 飛んでいる本人の好みは変えず、訪花を完了した先の集団に次の世代の特徴を残す。
export function pollinationGain(world, butterfly, flower) {
  const visitor = world.coevolution?.visitor;
  if (!visitor || visitor.id !== butterfly.id || !flower.heritage?.color) return .34;
  const patch = patchAt(world, flower);
  const reward = nectar(patch, visitor, flower);
  const share = .6 * reward;
  const color = seedColor(visitor.color, flower.heritage.color, .5, 0, []);
  const spread = (visitor.spread + traitValue(flower, 'branchSpread')) / 2;
  patch.color = seedColor(patch.color, color, share, 0, []);
  patch.spread = clamp(patch.spread + share * (spread - patch.spread));
  patch.visits++;
  return reward >= .32 ? 1 : .34;
}

export const midgeDensity = (world, p) => world.simulationVersion >= 64 ? patchAt(world, p).midges : 0;

export function frogHabitat(world, p) {
  const heron = world.coevolution.heron;
  if (heron && distance(heron, p) <= 7) return 0;
  return 1 + Math.floor(6 * midgeDensity(world, p));
}

function feedFrog(world, frog, canVisit) {
  const state = world.coevolution;
  const patch = patchAt(world, frog);
  const eaten = Math.min(.045, patch.midges * .2);
  patch.midges -= eaten;
  patch.feeding = clamp(patch.feeding + eaten);
  if (!canVisit || state.heron || patch.feeding < .48 || !eaten) return;
  for (const [dx, dy] of directions) {
    const x = frog.x + dx, y = frog.y + dy;
    if (tileAt(world, x, y)?.terrain !== 'water') continue;
    const room = tileAt(world, x + dx, y + dy)?.terrain === 'water';
    state.heron = { x: room ? x + dx : x, y: room ? y + dy : y, since: world.tick };
    patch.feeding = 0;
    recordEventAt(world, 'heron', 'カエルが小虫を食べている岸に、シラサギが舞い降りた。', state.heron);
    break;
  }
}

export function updateCoevolution(world) {
  const state = world.coevolution;
  const warmth = clamp((seasonInfo(world).temperature - 10) / 8);
  const canVisit = warmth > 0 && world.weather !== 'rain' && daylight(world) > 0;
  if (state.heron && (!canVisit || world.tick - state.heron.since >= HERON_STAY)) state.heron = null;
  const food = state.patches.map(() => 0);
  for (const flower of world.flowers) {
    if (flower.phase === 'bloom' && flower.reserve > 0) food[region(world, flower)] += cluster(flower);
  }
  for (const [i, patch] of state.patches.entries()) {
    const capacity = warmth * food[i] / (1 + food[i]);
    patch.midges = clamp(patch.midges + (capacity - patch.midges) * .05);
    patch.feeding = Math.max(0, patch.feeding - .0015);
  }
  const frog = world.outings.guest;
  if (frog?.kind === 'frog') feedFrog(world, frog, canVisit);
}

export function coevolutionDetail(world, point, blossomName) {
  if (!(world.simulationVersion >= 64)) return '';
  const patch = patchAt(world, point);
  const density = patch.midges >= .5 ? 'たくさん' : patch.midges >= .1 ? 'ちらほら' : 'わずか';
  const details = [];
  if (patch.visits) {
    const shape = blossomName?.({ branchSpread: patch.spread }) ?? '花';
    details.push('この辺りの蝶は' + (flowerColorName(patch.color) ?? patch.color) + 'の' + shape + 'が好き');
  }
  if (patch.midges >= .01) details.push('小虫が' + density);
  if (world.coevolution.heron && distance(world.coevolution.heron, point) <= 7) details.push('近くにシラサギ');
  return details.join('。');
}

export function validCoevolution(world) {
  if (world.simulationVersion < 64) return true;
  const state = world.coevolution;
  if (!Array.isArray(state?.patches) || state.patches.length !== COLUMNS * ROWS) return false;
  const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
  const traits = t => validColor(t?.color) && unit(t.spread);
  const { visitor, heron, patches } = state;
  return patches.every(p => traits(p) && unit(p.midges) && unit(p.feeding)
      && Number.isSafeInteger(p.visits) && p.visits >= 0)
    && patches.reduce((sum, p) => sum + p.visits, 0) <= world.stats.butterflyVisits
    && (visitor === null || traits(visitor) && world.butterflies.some(b => b.id === visitor.id))
    && (heron === null || Number.isSafeInteger(heron?.since) && heron.since >= ENVIRONMENT_INTERVAL
      && heron.since % ENVIRONMENT_INTERVAL === 0 && heron.since <= world.tick && world.tick - heron.since < HERON_STAY
      && Number.isInteger(heron.x) && Number.isInteger(heron.y) && tileAt(world, heron.x, heron.y)?.terrain === 'water'
      && directions.some(([dx, dy]) => tileAt(world, heron.x + dx, heron.y + dy)?.shore
        || tileAt(world, heron.x + 2 * dx, heron.y + 2 * dy)?.shore));
}
