import { drawPikarin, PIKARIN_SIZE, PIKARIN_ANCHOR } from './pikarin.js';
import { actorView } from '../simulation/actors.js';
import { currentDream, emotion } from '../character/personality.js';
import { currentVisit } from '../character/flower-memory.js';
import { watchingFamilyHabit } from '../character/family-habits.js';
import { mixColor, petalColor } from '../core/color.js';
import { drawSharedFlower, drawTrail, sharedFlowerLayout } from './flower-glow.js';
import { drawFamilyHearts } from './family-hearts.js';
import { cloverExclusions, drawPathClover, pathClover, PATH_WEAR } from './path-clover.js';
import { drawDream, drawPairedDream } from './dreams.js';
import { drawHeldTreasure, drawTreasureShelf } from './treasures.js';
import { TICKS_PER_DAY, NEST_MATERIAL_CAPACITY } from '../core/config.js';
import { daylight, seasonInfo } from '../simulation/time.js';
import { shelterPose } from '../character/shelter-pose.js';
import { sunbathPose } from '../character/sunbath-pose.js';
import { mealPose } from '../character/meal-pose.js';
import { lightSharingPose } from '../character/flower-light.js';
import { isNestViewingPoint } from '../character/nest-view.js';
import { bushFlowerStages, drawBushLeaves } from './bush-flowers.js';
import { branchSegments, treeCrownLobes, structureBlend } from '../simulation/tree-structure.js';
import { WORLD_MARGIN, gardenSceneLayout } from './scene-layout.js';
import { baseNestMaterials, furnishingsOf, FURNISHING_CAPACITY } from '../simulation/nest-furnishing.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { drawBird } from './birds.js';
import { drawFruitTree, fruitTreeGeometry, treeLeafColors, treeLine } from './fruit-tree.js';
import { drawOrnament } from './ornaments.js';
import { flowerAtStop } from '../character/walks.js';
import { drawWindSeed, drawButterfly, drawFoodCache } from './emergence.js';
import { drawPond, drawShallow } from './pond.js';
import { paintPixels } from './pixels.js';
import { drawFirefly } from './fireflies.js';

const PALETTE = Object.freeze({
  grass: ['#89c678', '#8ec97a', '#93cc7e', '#98ce81', '#9ed285'],
  dry: ['#aec577', '#b2c97a', '#b7cc7d', '#bbce80', '#bfd283'],
  shaded: ['#80bf7b', '#85c27d', '#8ac580', '#8fc883', '#94cb86'],
  soil: '#cfb988',
  trunk: '#786b45', trunkLight: '#a18a54', leavesDark: '#557d50',
  leaves: '#6c965b', leavesLight: '#87ad6b', leavesTop: '#a4c27a',
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// 出生・材料混合で保存された値だけを読み、旧個体は中立の形で描く。
const inherited = (entity, key) => clamp(finite(entity?.heritage?.[key], 0.5), 0, 1);
const materialForm = (entity, key) => clamp(finite(entity?.materialTraits?.[key], 0.5), 0, 1);
const architectureValue = (nest, key) => clamp(finite(nest?.architecture?.[key], 0.5), 0, 1);
const rimValues = nest => [0, 1, 2, 3].map(i => clamp(finite(nest?.architecture?.rim?.[i]), 0, 1));
// 混合値の端数を固定片へ配り、隣接する葉幅を同じ敷面に残す。
// 材料の個別の年代を復元するものではなく、中立値は従来の幅になる。
function materialLeafWidth(entity, base, h) {
  const desired = base + (materialForm(entity, 'leafWidth') - 0.5) * 4;
  const low = Math.floor(desired), fraction = desired - low;
  return low + ((h >>> 16) / 65536 < fraction ? 1 : 0);
}


const SEASON_ORDER = ['spring', 'summer', 'autumn', 'winter'];
const SEASON_PALETTES = Object.freeze({
  spring: { grass: PALETTE.grass, dry: PALETTE.dry, shaded: PALETTE.shaded,
    tuft: '#6aaa63', tuftLight: '#c5e889', leavesDark: '#557d50', leaves: '#6c965b', leavesLight: '#87ad6b', leavesTop: '#a4c27a' },
  summer: { grass: ['#77b971', '#7cbd73', '#81c177', '#86c57a', '#8bc97d'],
    dry: ['#a5b965', '#abbc69', '#b0c06c', '#b5c46f', '#b9c873'],
    shaded: ['#6db172', '#72b575', '#77b978', '#7dbd7c', '#82c17e'],
    tuft: '#589958', tuftLight: '#b0dc78', leavesDark: '#496f49', leaves: '#5c864f', leavesLight: '#79a05e', leavesTop: '#95b673' },
  autumn: { grass: ['#b2ad75', '#b9b47a', '#bfbb80', '#c4bf83', '#c9c58a'],
    dry: ['#b6a675', '#bcad79', '#c1b47e', '#c7ba86', '#ccc18d'],
    shaded: ['#9f9c73', '#a6a47b', '#adaa80', '#b4b185', '#b9b78a'],
    tuft: '#9b955e', tuftLight: '#d0c88c', leavesDark: '#98674b', leaves: '#b47f50', leavesLight: '#d09e60', leavesTop: '#dfbb7d' },
  winter: { grass: ['#a8af97', '#afb59d', '#b7bba3', '#bdc0aa', '#c3c6b0'],
    dry: ['#b7b19a', '#bdb7a0', '#c2bda7', '#c8c3ae', '#cdc9b6'],
    shaded: ['#96a18f', '#9ea997', '#a6b19f', '#aeb7a7', '#b4bcae'],
    tuft: '#8f9b81', tuftLight: '#c6cbb4', leavesDark: '#7c8064', leaves: '#949b77', leavesLight: '#adb18e', leavesTop: '#c3c6a7' },
});

const GRASS_SOIL_RGB = Object.freeze([parseInt(PALETTE.soil.slice(1), 16), 0xb8b18a]);

// 草房のないセルでも、保存された下草の減少・回復を地色から読めるようにする。
// 現在の日陰や葉量から草を減らす計算はせず、道の芯より薄い土色に留める。
function grassGroundColor(color, grass, shaded) {
  const missing = 1 - clamp(finite(grass, 0.7), 0, 1);
  return groundTint(color, GRASS_SOIL_RGB[shaded ? 1 : 0], missing * missing * 0.4);
}

function groundTint(color, to, ratio) {
  const from = parseInt(color.slice(1), 16);
  // 同じ8bit丸めを保ち、各成分で文字列を切り出し/組み立てる反復だけを省く。
  const red = Math.round((from >>> 16) * (1 - ratio) + (to >>> 16) * ratio);
  const green = Math.round(((from >>> 8) & 255) * (1 - ratio) + ((to >>> 8) & 255) * ratio);
  const blue = Math.round((from & 255) * (1 - ratio) + (to & 255) * ratio);
  return `#${((red << 16) | (green << 8) | blue).toString(16).padStart(6, '0')}`;
}

// 色は季節の境目でもつながり、木の形や地面の模様は保存されたまま変えない。
function seasonalPalette(season) {
  const index = Math.max(0, SEASON_ORDER.indexOf(season.key));
  const from = SEASON_PALETTES[SEASON_ORDER[index]], to = SEASON_PALETTES[SEASON_ORDER[(index + 1) % 4]];
  const progress = clamp(finite(season.progress), 0, 1);
  const ratio = progress * progress * (3 - 2 * progress);
  const palette = Object.fromEntries(Object.keys(from).map(key => [key, Array.isArray(from[key])
    ? from[key].map((color, i) => mixColor(color, to[key][i], ratio)) : mixColor(from[key], to[key], ratio)]));
  // 同じ季節の配色は一度だけ混ぜ、全ての株と遮蔽用の描画で共有する。
  palette.treeLeaves = treeLeafColors(palette);
  palette.bushLeaves = [
    mixColor('#31554e', palette.leavesDark, .35), mixColor('#46785e', palette.leavesDark, .35),
    mixColor('#659568', palette.leaves, .35), mixColor('#8bb97c', palette.leavesLight, .35),
    mixColor('#d4e995', palette.leavesTop, .35),
  ];
  return palette;
}

// 描画専用の座標ハッシュ。シミュレーションの乱数や状態には触れない。
export function hash(x, y, seed = 0) {
  let value = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

export function seedNumber(seed) {
  let result = 2166136261;
  for (const letter of String(seed ?? 'pikarin')) result = Math.imul(result ^ letter.charCodeAt(0), 16777619);
  return result >>> 0;
}

function groundPatch(x, y, seed) {
  const gx = Math.floor(x / 6), gy = Math.floor(y / 5);
  // 外縁の負座標も同じ補間区間へつなぐ。世界内の非負座標は従来の演算順を保つ。
  const sx = (x < 0 ? x - gx * 6 : x % 6) / 6;
  const sy = (y < 0 ? y - gy * 5 : y % 5) / 5;
  const tx = sx * sx * (3 - 2 * sx), ty = sy * sy * (3 - 2 * sy);
  const top = hash(gx, gy, seed) % 1000 / 1000 * (1 - tx) + hash(gx + 1, gy, seed) % 1000 / 1000 * tx;
  const bottom = hash(gx, gy + 1, seed) % 1000 / 1000 * (1 - tx) + hash(gx + 1, gy + 1, seed) % 1000 / 1000 * tx;
  return Math.min(4, Math.floor((top * (1 - ty) + bottom * ty) * 5));
}

function rect(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
}

/** 曲線も1pxの水平線に展開して、アンチエイリアスを作らない。 */
function ellipse(ctx, color, cx, cy, rx, ry) {
  cx = Math.round(cx); cy = Math.round(cy);
  rx = Math.max(1, Math.round(rx)); ry = Math.max(1, Math.round(ry));
  ctx.fillStyle = color;
  for (let y = -ry; y <= ry; y += 1) {
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
    ctx.fillRect(cx - half, cy + y, half * 2 + 1, 1);
  }
}

function shadow(ctx, x, y, width, height) {
  ellipse(ctx, 'rgba(57,83,48,0.13)', x, y, width, height);
}

function flowerStemHeight(flower, tile) {
  return (tile > 8 ? 5 : 4) + Math.round((inherited(flower, 'height') - 0.5) * 4);
}

function drawFlower(ctx, flower, tile, visualTime, rainy) {
  if (!flower || !Number.isFinite(flower.x) || !Number.isFinite(flower.y)) return;
  const h = hash(flower.x, flower.y, finite(flower.id));
  const rootX = Math.round((flower.x + 0.5) * tile) + (h % 3) - 1;
  const rootY = Math.round((flower.y + 0.7) * tile);
  const vitality = clamp(finite(flower.vitality, 1), 0, 1);
  const weak = vitality < 0.35;
  const stem = weak ? '#8e8052' : '#486f48';
  const sway = breeze(visualTime, h % 31 / 5, rainy);
  const progress = clamp(finite(flower.progress), 0, 1);
  if (flower.phase === 'dormant') {
    rect(ctx, '#998664', rootX - 1, rootY, 3, 1);
    rect(ctx, '#b4a17a', rootX, rootY - 1);
    return;
  }
  // 同じ株の低い葉を残す。株元と左右は固定し、風や隣接株から葉量を作らない。
  const leafGrowth = flower.phase === 'sprout' ? 0.15 + progress * 0.25
    : flower.phase === 'bud' ? 0.4 + progress * 0.6
    : flower.phase === 'seed' ? 0.8 - progress * 0.65
    : 1 - Math.max(0, progress - 0.75) * 0.8;
  const leafAmount = leafGrowth * (0.25 + vitality * 0.75);
  const compact = tile <= 8;
  const leafRadius = Math.max(1, Math.round((compact ? 3 : 5) * leafAmount * (1 + (inherited(flower, 'leafWidth') - 0.5) * 0.8)));
  const leafColor = weak ? '#a4a16b' : '#76a460';
  const leafTip = weak ? '#c9b982' : '#b7d873';
  const leaf = (color, x, y, width = 1, height = 1) => rect(ctx, color,
    rootX + (h & 1 ? -x - width + 1 : x), rootY + y, width, height);
  // 株元で両側の葉を重ね、片方の先を一段高くする。
  leaf(stem, -1, 0, 3);
  if (leafRadius > 1) {
    leaf(stem, -leafRadius + 1, -1, leafRadius - 1);
    leaf(leafColor, -leafRadius, -2, leafRadius - 1);
    leaf(stem, 1, -1, leafRadius - 1);
    leaf(leafColor, 2, -2, leafRadius - 1);
  }
  if (leafRadius > 2) {
    leaf(leafTip, -leafRadius, -3, 2);
    leaf(leafColor, -2, -1);
    leaf(leafTip, leafRadius, -2);
    leaf(leafColor, 1, -1);
  }
  if (flower.phase === 'sprout') {
    rect(ctx, stem, rootX, rootY - 2, 1, 3);
    leaf(leafColor, -2, -2, 2);
    leaf(leafTip, -2, -3);
    leaf(leafColor, 1, -2);
    leaf(leafTip, 1, -3, progress > 0.5 ? 2 : 1);
    return;
  }
  const tall = flowerStemHeight(flower, tile);
  const headX = rootX + sway, headY = rootY - tall;
  rect(ctx, stem, rootX, headY + 2, 1, tall - 1);
  rect(ctx, stem, headX, headY + 1, 1, 2);
  if (leafAmount >= 0.45) leaf(leafColor, -1, -2);
  if (flower.phase === 'seed') {
    if (progress < 0.5) {
      rect(ctx, '#7f905b', headX - 1, headY - 1, 3, 3);
      rect(ctx, '#b0ba7e', headX, headY - 1, 1, 2);
      return;
    }
    rect(ctx, '#815438', headX - 1, headY - 1, 3, 3);
    rect(ctx, '#bd8746', headX - 1, headY - 1, 2, 2);
    rect(ctx, '#e9cd95', headX - 2, headY - 1, 1, 2);
    rect(ctx, '#e9cd95', headX + 2, headY - 1, 1, 2);
    rect(ctx, '#fff0c1', headX - 1, headY - 2, 2);
    rect(ctx, '#fff0c1', headX + 1, headY - 1);
    return;
  }
  const tint = petalColor(flower);
  if (flower.phase === 'bud') {
    const swollen = progress > 0.5;
    rect(ctx, stem, headX - 1, headY, 3);
    rect(ctx, leafColor, headX - 1, headY - 1);
    rect(ctx, tint, headX, headY - 2, 1, 3);
    if (swollen) {
      // 先端を一粒に絞り、横から届く光をつぼみの透過範囲に巻き込まない。
      rect(ctx, tint, headX - 1, headY - 1, 3);
      rect(ctx, mixColor(tint, '#884452', .4), headX + 1, headY - 1);
    }
    rect(ctx, mixColor(tint, '#fffced', .7), headX, headY - (swollen ? 3 : 2));
    return;
  }
  // 花色は株ごとに保ち、日を受ける上縁と下向きの花弁の陰だけに明暗をつける。
  const petal = progress < 0.75 ? tint : mixColor(tint, '#a3966b', 0.32);
  if (progress >= 0.9) {
    rect(ctx, petal, headX - 2, headY, 1, 2);
    rect(ctx, petal, headX + 2, headY, 1, 2);
    rect(ctx, '#7f905b', headX - 1, headY - 1, 3, 3);
    rect(ctx, '#b0ba7e', headX, headY - 1, 1, 2);
    return;
  }
  const rim = mixColor(petal, '#fffced', 0.55);
  const shade = mixColor(petal, '#80325c', 0.44);
  if (progress < 0.2) {
    rect(ctx, rim, headX - 2, headY - 2, 2);
    rect(ctx, rim, headX + 1, headY - 2, 2);
    rect(ctx, petal, headX - 2, headY - 1, 5, 2);
    rect(ctx, petal, headX - 1, headY + 1, 3);
    rect(ctx, shade, headX - 1, headY + 2, 3, 1);
  } else if (progress >= 0.75) {
    rect(ctx, rim, headX - 1, headY - 2, 2, 1);
    rect(ctx, petal, headX - 2, headY - 1, 5, 2);
    rect(ctx, petal, headX - 1, headY + 1, 3, 1);
    rect(ctx, shade, headX - 2, headY + 1);
    rect(ctx, shade, headX + 2, headY + 1);
  } else {
    const cluster = inherited(flower, 'flowerCluster');
    // 花房の短い脇花は主花の奥に置き、茎が手前の花弁を横切らないようにする。
    if (cluster > 0.66) for (const side of [-1, 1]) {
      const sideX = headX + side * (compact ? 3 : 4), sideY = headY + 2;
      treeLine((px, py) => rect(ctx, stem, px, py), { x: rootX, y: rootY - 1 }, { x: sideX, y: sideY });
      rect(ctx, tint, sideX - 1, sideY, 3, 1);
      rect(ctx, rim, sideX, sideY - 1);
      rect(ctx, shade, sideX, sideY + 1);
      rect(ctx, '#ffda62', sideX, sideY);
    }
    // 上一枚、左右二枚、下二枚の間に切れ込みを残す。単輪は下の花弁が広く開く。
    rect(ctx, rim, headX - 1, headY - 3, 3);
    rect(ctx, tint, headX - 1, headY - 2, 3);
    rect(ctx, tint, headX - 3, headY - 1, 7, 3);
    for (const side of [-1, 1]) {
      const edgeX = headX + side * 3;
      rect(ctx, rim, edgeX, headY - 2);
      rect(ctx, rim, headX + side * 2, headY - 1);
      rect(ctx, shade, edgeX, headY + 1);
      const lowerX = headX + (side < 0 ? -2 : 1);
      rect(ctx, tint, lowerX, headY + 2, 2);
      rect(ctx, shade, lowerX, headY + 3, 2);
      if (cluster < 0.34) rect(ctx, tint, edgeX, headY + 2);
    }
    rect(ctx, '#ef912d', headX - 1, headY, 3);
    rect(ctx, '#fff4a3', headX, headY - 1);
  }
  rect(ctx, '#ffdb55', headX, headY);
  rect(ctx, '#b36c29', headX, headY + 1);
}

function observedFlower(world, pose) {
  const c = world.character;
  if (world.social?.task?.kind === 'stroll' && !pose?.moving && !c.path.length) return flowerAtStop(world);
  if (!c || pose?.moving || c.action !== 'inspect' || c.intent !== 'inspect' || c.inspectKind !== 'flower'
    || !Array.isArray(c.path) || c.path.length || c.target?.x !== c.x || c.target?.y !== c.y
    || !Number.isInteger(c.inspectFlowerId)) return null;
  const flower = Array.isArray(world.flowers) ? world.flowers.find(item => item?.id === c.inspectFlowerId) : null;
  if (!flower || !['bud', 'bloom'].includes(flower.phase)) return null;
  const dx = c.x - flower.x, dy = c.y - flower.y;
  return Math.abs(dx) + Math.abs(dy) <= 1 || (dy === 0 && Math.abs(dx) === 3) ? flower : null;
}

// 光粒は作業の向きを示すだけで、粒ごとの移転量や成長を作らない。
// 本体Canvas/透過マスクへ含めず、地面の深度へ置いて手前の植物に隠す。
function drawSharedLight(ctx, sharing, characterPoint, tile, actionTicks, visualTime) {
  const flower = sharing.flower;
  const direction = sharing.facing === 'left' ? -1 : 1;
  const bob = Math.floor(visualTime / 900) % 2 ? 2 : 1;
  const lean = Math.round(Math.sin(visualTime / 1200));
  const fromX = characterPoint.x + lean + direction * 18;
  const fromY = characterPoint.y - 11 + bob;
  const h = hash(flower.x, flower.y, finite(flower.id));
  const toX = Math.round((flower.x + 0.5) * tile) + h % 3 - 1;
  const toY = Math.round((flower.y + 0.7) * tile) - 2;
  const count = tile <= 8 ? 1 : 2;
  for (let i = 0; i < count; i++) {
    const phase = (actionTicks + i * 4) % 8;
    // 到着の直後は消え、次の小粒を手元から送る。線で結ばない。
    if (phase === 7) continue;
    const progress = phase / 6;
    const x = Math.round(fromX + (toX - fromX) * progress);
    const y = Math.round(fromY + (toY - fromY) * progress);
    if (phase < 5) {
      rect(ctx, '#c89c50', x - 1, y, 3, 1);
      rect(ctx, '#c89c50', x, y - 1, 1, 3);
    }
    rect(ctx, '#fff0b0', x, y);
  }
}

function drawSeedling(ctx, seedling, tile) {
  if (!seedling || !Number.isFinite(seedling.x) || !Number.isFinite(seedling.y)) return;
  const x = Math.round((seedling.x + 0.5) * tile), y = Math.round((seedling.y + 0.7) * tile);
  if (seedling.fruit) {
    rect(ctx, '#884831', x - 1, y - 3, 3, 4);
    rect(ctx, '#b25935', x - 2, y - 2, 5, 2);
    rect(ctx, '#f38c47', x - 1, y - 3, 3, 3);
    rect(ctx, '#ffd37d', x - 2, y - 2, 2);
    rect(ctx, '#fff0ae', x - 1, y - 3);
    rect(ctx, '#4a6a37', x, y - 4, 2);
    rect(ctx, '#84a643', x + 1, y - 5, 2);
    return;
  }
  rect(ctx, '#785438', x - 1, y, 3);
  rect(ctx, '#c08042', x, y - 1, 2);
  rect(ctx, '#f8d48a', x, y - 1);
}

// 小さな変位だけをゆっくり渡す。根元と個体の形は動かさない。
function breeze(visualTime, offset, rainy = false) {
  return Math.round(Math.sin(visualTime / (rainy ? 1600 : 2400) + offset) * 0.8);
}

function pathWidth(wear, tile) {
  return clamp(Math.round(tile * (0.06 + wear * 0.27)) * 2 + 1, 1, Math.max(1, tile - 2));
}

function grassClump(ctx, x, rootY, amount, fertility, tile, sway, dry, shaded, palette, shore = false) {
  const count = amount > .44 ? 3 : amount > .26 ? 2 : 1;
  const height = Math.round(1 + amount * (tile <= 8 ? 3 : 4)) + (shore ? 1 : 0);
  const color = dry ? mixColor(palette.tuft, '#a69969', 0.4) : shaded ? mixColor(palette.tuft, '#65795e', 0.3) : palette.tuft;
  const side = hash(x, rootY) & 1 ? 1 : -1;
  if (count > 1) rect(ctx, palette.grass[0], x - 1, rootY, count + 1);
  for (let blade = 0; blade < count; blade += 1) {
    const lean = blade === 0 ? 0 : blade === 1 ? side : -side;
    const tall = Math.max(1, height - blade);
    if (tall > 1) rect(ctx, color, x + lean, rootY - tall + 2, 1, tall - 1);
    const tip = !blade && fertility > .4 && tall > 1 ? palette.tuftLight : color;
    const bend = tall > 1 ? sway : 0;
    rect(ctx, tip, x + (lean ? lean * 2 : bend), rootY - tall + 1);
  }
}

// 地図をまたぐ固定の凹凸模様。描画時刻や世界用乱数によって位置を変えない。
function groundNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy, seed) / 4294967295 * (1 - sx) + hash(ix + 1, iy, seed) / 4294967295 * sx;
  const bottom = hash(ix, iy + 1, seed) / 4294967295 * (1 - sx) + hash(ix + 1, iy + 1, seed) / 4294967295 * sx;
  return top * (1 - sy) + bottom * sy;
}

// 凹凸と水たまりの核を同じ2回の計算で求める。水際の判定だけなら核は不要。
function groundLevel(x, y, tile, seed, core, index) {
  const wx = (x + .5) / tile, wy = (y + .5) / tile;
  const broad = groundNoise(wx / 1.85, wy / 1.35, seed ^ 0x51ed270b);
  const fine = groundNoise(wx / .63, wy / .58, seed ^ 0x2c9277b5);
  if (core) core[index] = broad * .2 + fine * .8;
  return Math.fround(broad * .8 + fine * .2);
}

function createWetPattern(width, height, tile, seed) {
  const pixelWidth = width * tile, pixelHeight = height * tile;
  const levels = new Uint8Array(pixelWidth * pixelHeight);
  // 広い凹凸の値が低い場所にも、同じ模様の細かな成分から小さな水面を残す。
  // 水量では順位を変えず、乾燥時には同じ位置から縮める。中央の定型模様は使わない。
  const coreLevels = new Float32Array(tile * tile);
  const maxCorePixels = Math.round(tile * tile * 0.14);
  const cores = new Uint8Array(width * height * maxCorePixels);
  // 草地の色むらは同じ起伏から横線にまとめ、マス別の配列を作らず開始位置だけを持つ。
  const marks = [], meadowOffsets = new Uint32Array(width * height + 1);
  const pixels = new Uint8Array(tile * tile);
  const byLevel = (a, b) => coreLevels[b] - coreLevels[a] || a - b;
  for (let cy = 0; cy < height; cy += 1) for (let cx = 0; cx < width; cx += 1) {
    const px = cx * tile, py = cy * tile;
    for (let y = 0; y < tile; y += 1) {
      let start = 0, tone = 0;
      for (let x = 0; x < tile; x += 1) {
        const index = (py + y) * pixelWidth + px + x, local = y * tile + x;
        const level = groundLevel(px + x, py + y, tile, seed, coreLevels, local);
        levels[index] = Math.floor(level * 255);
        pixels[local] = local;
        const next = level < .26 ? 1 : level > .74 ? 2 : 0;
        if (next === tone) continue;
        if (tone) marks.push(start, y, x - start, tone);
        tone = next;
        start = x;
      }
      if (tone) marks.push(start, y, tile - start, tone);
    }
    meadowOffsets[cy * width + cx + 1] = marks.length;
    pixels.sort(byLevel);
    // 1マスは最大144画素。水が最も深くても核になる上位の位置だけを順番に保存。
    const first = (cy * width + cx) * maxCorePixels;
    for (let rank = 0; rank < maxCorePixels; rank++) cores[first + rank] = pixels[rank];
  }
  const interpolation = Array.from({ length: tile }, (_, pixel) => {
    const coordinate = (pixel + 0.5) / tile - 0.5;
    const offset = Math.floor(coordinate), fraction = coordinate - offset;
    return { offset, weight: fraction * fraction * (3 - 2 * fraction) };
  });
  return { levels, cores, maxCorePixels, pixelWidth, width, height, interpolation, seed,
    meadow: Uint8Array.from(marks), meadowOffsets,
    wetness: new Float32Array(width * height), puddles: new Float64Array(width * height).fill(NaN),
    // 1行は通常12px、狭幅8px。横線と反射位置の判定を同じ16ビットで賄う。
    mask: new Uint16Array(width * height * tile), dirty: new Uint8Array(width * height).fill(1) };
}

function drawWetGround(ctx, cell, px, py, tile, h, visualTime, raining, water, reflection, pattern) {
  const puddle = clamp(finite(cell.puddle), 0, 1);
  if (puddle <= 0) return;
  // 少量の水は土の湿りとして見せ、すべてのセルへ水面を置かない。
  rect(ctx, `rgba(57,82,69,${(puddle * 0.12).toFixed(3)})`, px, py, tile, tile);
  if (puddle <= 0.035) return;
  const { levels, cores, maxCorePixels, pixelWidth, mask, wetness, width, height, interpolation, dirty } = pattern;
  const coreCount = Math.floor(Math.max(0, puddle - 0.2) / 0.8 * maxCorePixels);
  const cellX = px / tile, cellY = py / tile;
  const cellIndex = cellY * width + cellX, maskOffset = cellIndex * tile;
  // 水量が減ると同じ凹みの内側へ縮む。横につながる水面もセル外へ描き越さない。
  // 色と波紋は毎回描き、全セルの水量が同じ間だけ形状を再利用する。
  if (dirty[cellIndex]) {
    for (let y = 0; y < tile; y += 1) {
      const iy = interpolation[y], sy = cellY + iy.offset;
      const top = Math.max(0, sy) * width, bottom = Math.min(height - 1, sy + 1) * width;
      let row = 0;
      for (let x = 0; x < tile; x += 1) {
        const ix = interpolation[x], sx = cellX + ix.offset;
        const left = Math.max(0, sx), right = Math.min(width - 1, sx + 1);
        const upper = wetness[top + left] * (1 - ix.weight) + wetness[top + right] * ix.weight;
        const lower = wetness[bottom + left] * (1 - ix.weight) + wetness[bottom + right] * ix.weight;
        // 隣接する水量も描画だけでなじませ、セル境界の四角い切れ目を避ける。
        const local = upper * (1 - iy.weight) + lower * iy.weight;
        const index = (py + y) * pixelWidth + px + x;
        const threshold = 0.83 - local * 0.2, band = Math.floor(threshold * 255);
        // 8ビットで決まらない境界だけ元の精度で比較し、浅い水の1画素も動かさない。
        if (levels[index] > band || (levels[index] === band
          && groundLevel(px + x, py + y, tile, pattern.seed) > threshold)) row |= 1 << x;
      }
      mask[maskOffset + y] = row;
    }
    for (let i = 0; i < coreCount; i++) {
      const pixel = cores[cellIndex * maxCorePixels + i];
      mask[maskOffset + Math.floor(pixel / tile)] |= 1 << (pixel % tile);
    }
    dirty[cellIndex] = 0;
  }
  ctx.fillStyle = water;
  for (let y = 0; y < tile; y++) {
    const row = mask[maskOffset + y];
    if (!row) continue;
    for (let x = 0; x < tile; x++) {
      if (!(row & (1 << x))) continue;
      const start = x;
      while (row & (1 << (x + 1))) x++;
      ctx.fillRect(px + start, py + y, x - start + 1, 1);
    }
  }
  const onWater = (x, y) => x >= 0 && x < tile && y >= 0 && y < tile && mask[maskOffset + y] & (1 << x);
  const cx = 1 + (h >>> 4) % Math.max(1, tile - 2), cy = 1 + (h >>> 12) % Math.max(1, tile - 2);
  if (h % 5 === 0 && onWater(cx - 1, cy) && onWater(cx, cy) && onWater(cx + 1, cy)) {
    rect(ctx, reflection, px + cx - 1, py + cy, 3, 1);
  }
  const phase = (visualTime + h % 2300) % 2300;
  if (raining && h % 4 === 0 && onWater(cx, cy) && phase < 1050) {
    const radius = 1 + Math.floor(phase / 360);
    // 波紋の点も水面の形で切り取り、草地や隣の岸へ白い輪をはみ出させない。
    for (let dx = -radius + 1; dx < radius; dx += 1) {
      for (const dy of [-1, 1]) if (onWater(cx + dx, cy + dy)) {
        rect(ctx, reflection, px + cx + dx, py + cy + dy);
      }
    }
    for (const dx of [-radius, radius]) if (onWater(cx + dx, cy)) {
      rect(ctx, reflection, px + cx + dx, py + cy);
    }
  }
}

// 外側は描画だけの背景。隣接セルの状態を読み、地色の模様は外側の座標へ続ける。資源や通行跡は複製しない。
function drawOuterGround(ctx, world, tile, width, height, seed, visualTime, palette, visibleRange) {
  const minX = -Math.ceil(WORLD_MARGIN.left / tile), maxX = width + Math.ceil(WORLD_MARGIN.right / tile);
  const minY = -Math.ceil(WORLD_MARGIN.top / tile), maxY = height + Math.ceil(WORLD_MARGIN.bottom / tile);
  const firstX = visibleRange ? clamp(visibleRange.firstX, minX, maxX) : minX;
  const lastX = visibleRange ? clamp(visibleRange.lastX, minX, maxX) : maxX;
  const firstY = visibleRange ? clamp(visibleRange.firstY, minY, maxY) : minY;
  const lastY = visibleRange ? clamp(visibleRange.lastY, minY, maxY) : maxY;
  for (let y = firstY; y < lastY; y += 1) for (let x = firstX; x < lastX; x += 1) {
    if (x >= 0 && x < width && y >= 0 && y < height) continue;
    const sx = clamp(x, 0, width - 1), sy = clamp(y, 0, height - 1);
    const cell = world.tiles[sy * width + sx] ?? {};
    const px = x * tile, py = y * tile, h = hash(x, y, seed);
    if (cell.terrain === 'water') {
      drawPond(ctx, world, x, y, tile, h, visualTime, palette);
      continue;
    }
    const dry = finite(cell.moisture, 0.5) < 0.25;
    const shaded = finite(cell.moisture, 0.5) > 0.45 && finite(cell.shade) > 0.35;
    const colors = dry ? palette.dry : shaded ? palette.shaded : palette.grass;
    rect(ctx, grassGroundColor(colors[groundPatch(x, y, seed)], cell.grass, shaded), px, py, tile, tile);
    const grass = clamp(finite(cell.grass, 0.7), 0, 0.35);
    if (grass > 0.18 && h % 7 === 0) {
      const tx = px + 3 + h % Math.max(1, tile - 6), rootY = py + 3 + (h >>> 6) % Math.max(1, tile - 4);
      grassClump(ctx, tx, rootY, grass, finite(cell.fertility, 0.5), tile,
        breeze(visualTime, x * 0.35 + y * 0.18, world.weather === 'rain'), dry, shaded, palette);
    }
  }
}

const SMALL_STONE = ['  hhh  ', ' hlffb ', 'hlfffbs', ' fbbbs ', '  ssd  '];
const LARGE_STONE = ['   hhhh    ', ' hhlllffb  ', 'hlfffffffbs', 'ffffbblffbs', 'bfffbfffbbd', ' bbbssbbsd ', '  ssssssd  '];
const DRY_STONE = { h: '#f9ecc4', l: '#e2dcc3', f: '#c2c6b6', b: '#929e98', s: '#657378', d: '#586454' };
const WET_STONE = { ...DRY_STONE, d: '#426d7c', s: '#577586' };

function drawSteppingStone(ctx, x, y, tile, wet) {
  const shape = tile <= 8 ? SMALL_STONE : LARGE_STONE;
  paintPixels(ctx, shape, wet ? WET_STONE : DRY_STONE, x - (shape[0].length >> 1), y - (shape.length >> 1) - 1);
  if (wet) rect(ctx, '#b7ece6', x - (tile <= 8 ? 2 : 3), y + (shape.length >> 1), tile / 2);
}

const SHORE_DIRECTIONS = [[0, 1], [1, 0], [-1, 0], [0, -1]];

function drawGround(ctx, world, tile, width, height, seed, visualTime, seasonPalette, wetPattern, visibleRange) {
  const night = world.simulationVersion >= 48 && !daylight(world);
  const reserved = cloverExclusions(world);
  const landAt = (x, y) => x >= 0 && x < width && y >= 0 && y < height ? world.tiles?.[y * width + x] : null;
  const raining = world.weather === 'rain';
  const wetColor = mixColor(seasonPalette.grass[2], '#7caaa9', 0.56);
  const wetReflection = mixColor(wetColor, '#c7d7ce', 0.35);
  const firstX = visibleRange ? clamp(visibleRange.firstX, 0, width) : 0;
  const lastX = visibleRange ? clamp(visibleRange.lastX, 0, width) : width;
  const firstY = visibleRange ? clamp(visibleRange.firstY, 0, height) : 0;
  const lastY = visibleRange ? clamp(visibleRange.lastY, 0, height) : height;
  for (let y = firstY; y < lastY; y += 1) {
    for (let x = firstX; x < lastX; x += 1) {
      const cell = landAt(x, y) ?? {};
      const px = x * tile, py = y * tile;
      const h = hash(x, y, seed);
      if (cell.terrain === 'water') {
        drawPond(ctx, world, x, y, tile, h, visualTime, seasonPalette, wetPattern);
        continue;
      }

      const moisture = clamp(finite(cell.moisture, 0.5), 0, 1);
      const dry = moisture < 0.25;
      const shaded = moisture > 0.45 && finite(cell.shade) > 0.35;
      const palette = dry ? seasonPalette.dry : shaded ? seasonPalette.shaded : seasonPalette.grass;
      const patch = groundPatch(x, y, seed);
      const grass = clamp(finite(cell.grass, 0.7), 0, 1);
      const groundColor = grassGroundColor(palette[patch], grass, shaded);
      rect(ctx, groundColor, px, py, tile, tile);
      const { meadow: marks, meadowOffsets } = wetPattern;
      const index = y * width + x;
      // 半透明の横線は初回と再描画で色の丸めがずれる。マスごとに必要な色だけ確定する。
      let sunlit, shadowed;
      for (let i = meadowOffsets[index]; i < meadowOffsets[index + 1]; i += 4) {
        ctx.fillStyle = marks[i + 3] === 1
          ? (sunlit ??= groundTint(groundColor, 0xf6f383, .14))
          : (shadowed ??= groundTint(groundColor, 0x28704c, .09));
        ctx.fillRect(px + marks[i], py + marks[i + 1], marks[i + 2], 1);
      }
      const wear = clamp(finite(cell.wear), 0, 1);
      const fertility = clamp(finite(cell.fertility, 0.5), 0, 1);
      const centerX = px + Math.floor(tile / 2), centerY = py + Math.floor(tile / 2);
      const hasPath = wear > PATH_WEAR;
      if (hasPath) {
        // 繰り返し通った道だけ土色を締める。草地や材料の基準色は保つ。
        const soil = mixColor(shaded ? '#b8b18a' : PALETTE.soil,
          shaded ? '#92916c' : '#a38b62', clamp((wear - PATH_WEAR) / 0.66, 0, 1) * 0.65);
        const core = pathWidth(wear, tile), radius = Math.floor(core / 2);
        if (core < 3) rect(ctx, soil, centerX, centerY);
        else ellipse(ctx, soil, centerX, centerY, radius, radius);
        // 境目は両セルの細い方へそろえ、描画順で接続が切れないようにする。
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const next = landAt(x + dx, y + dy);
          if (next?.terrain === 'land' && finite(next.wear) > PATH_WEAR) {
            const joining = Math.min(core, pathWidth(clamp(finite(next.wear), 0, 1), tile));
            const half = Math.floor(joining / 2);
            const startX = dx < 0 ? px : dx > 0 ? centerX : centerX - half;
            const startY = dy < 0 ? py : dy > 0 ? centerY : centerY - half;
            rect(ctx, soil, startX, startY, dx ? (dx < 0 ? centerX - px + 1 : px + tile - centerX) : joining,
              dy ? (dy < 0 ? centerY - py + 1 : py + tile - centerY) : joining);
          }
        }
        if (wear < 0.6 && grass > 0.22 && tile >= 6) {
          // 回復する葉は固定した隅から戻す。道の芯には描かない。
          const edgeX = px + (h % 2 ? 2 : tile - 3);
          const edgeY = py + ((h >>> 3) % 2 ? 2 : tile - 2);
          const edgeHeight = grass > 0.45 ? 2 : 1;
          rect(ctx, seasonPalette.tuft, edgeX, edgeY - edgeHeight + 1, 1, edgeHeight);
          rect(ctx, seasonPalette.tuft, edgeX + (h % 2 ? -1 : 1), edgeY);
        }
      } else if (grass < 0.18) {
        const radius = clamp(Math.round(tile * (0.2 + (0.18 - grass) * 0.8)), 1, Math.max(1, Math.floor(tile / 2) - 1));
        ellipse(ctx, shaded ? '#a7aa7c' : '#b6b782', centerX, centerY, radius, Math.max(1, radius - 1));
      }

      drawWetGround(ctx, cell, px, py, tile, h, visualTime, raining, wetColor, wetReflection, wetPattern);
      if (world.simulationVersion >= 40) drawShallow(ctx, world, cell, x, y, tile, visualTime, wetPattern);

      // 固定した広い群落の中に草をまとめる。本数と背丈は実際の草量だけで決める。
      const meadowPatch = groundPatch(x + 17, y + 11, seed);
      const clover = !hasPath && !reserved.has(y * width + x) && pathClover(cell, h);
      if (clover) drawPathClover(ctx, clover, px, py, tile, h, seasonPalette);
      else if (!hasPath && grass > 0.18 && h % (meadowPatch >= 3 ? 3 : 5) === 0 && tile >= 6) {
        const tx = px + 3 + h % Math.max(1, tile - 6);
        const rootY = py + 3 + (h >>> 6) % Math.max(1, tile - 4);
        const sway = breeze(visualTime, x * 0.35 + y * 0.18, raining);
        grassClump(ctx, tx, rootY, grass, fertility, tile, sway, dry, shaded, seasonPalette);
      }
      // 岸に接する草だけを小さな群落にする。水の外へ新しい地形は作らない。
      if (h % 2 === 0 && wear < 0.3 && grass > 0.18) {
        for (const [dx, dy] of SHORE_DIRECTIONS) {
          if (landAt(x + dx, y + dy)?.terrain !== 'water') continue;
          const rx = px + Math.round(tile / 2) + dx * Math.floor(tile / 3);
          const ry = py + Math.round(tile / 2) + dy * Math.floor(tile / 3);
          const sway = breeze(visualTime, x * 0.35 + y * 0.18, raining);
          // 岸も同じ下草の現量を描く。根元は固定し、乾湿と季節の色を通常草と共有する。
          grassClump(ctx, rx, ry + 1, grass, fertility, tile, sway, dry, shaded, seasonPalette, true);
          break;
        }
      }
      if (h % 79 === 0 && wear < 0.2) {
        const stoneY = py + tile - 3;
        rect(ctx, '#7e9b74', px + 1, stoneY, 5);
        rect(ctx, '#b0bb92', px + 1, stoneY - 1, 4);
        rect(ctx, '#d6dba2', px + 2, stoneY - 2, 2);
        rect(ctx, '#859d78', px + 6, stoneY + 1, 2);
        rect(ctx, '#c3cd97', px + 6, stoneY);
      }
      drawGroundTraces(ctx, cell, px, py, tile, h, groundColor, !(world.simulationVersion >= 39));
      if (cell.flowerGlow) drawTrail(ctx, cell.flowerGlow, centerX, centerY, tile, h, visualTime, night);
      if (cell.stone) drawSteppingStone(ctx, centerX, centerY + 1, tile, surfaceWater(cell) > 0.05);
    }
  }
}

const LEAF_MARKS = [
  [[0, 0], [1, 0], [1, -1]],
  [[0, 0], [0, -1], [1, -1]],
  [[0, 0], [1, 0], [0, 1]],
  [[0, 0], [0, -1], [-1, -1]],
];
// 同じ裾から少しずつ厚くなる低い輪郭。sは暗い裾、b/lは重なる葉。
const LEAF_PILE_SHAPES = [
  ['........', '........', '........', '..blb...', '.sbbss..'],
  ['........', '........', '...lb...', '..blbb..', '.sbbsss.'],
  ['........', '........', '..blb...', '.blbbb..', 'ssbbssss'],
  ['........', '...l....', '.bblbbl.', '.lbblbb.', 'ssbbbsss'],
  ['...l....', '..blb...', '.bblbbl.', 'blbblbbb', 'ssbbbsss'],
];
const COMPACT_LEAF_PILE_SHAPES = [
  ['......', '......', '..lb..', '.sbss.'],
  ['......', '......', '.blb..', '.sbbss'],
  ['......', '..b...', '.blbb.', '.sbbss'],
  ['......', '..b...', 'blbblb', 'ssbbss'],
  ['..l...', '.blb..', 'blbblb', 'ssbbss'],
];
// 固定形状の走査は読込時だけ。世界・葉量・位置の履歴は保持しない。
function compileLeafPile(rows) {
  const runs = [];
  for (let row = 0; row < rows.length; row += 1) {
    for (let column = 0; column < rows[row].length;) {
      const mark = rows[row][column];
      let end = column + 1;
      while (end < rows[row].length && rows[row][end] === mark) end += 1;
      if (mark !== '.') runs.push({ mark, x: column, mirrorX: rows[row].length - end,
        y: row, width: end - column });
      column = end;
    }
  }
  return { width: rows[0].length, runs };
}
const LEAF_PILE_RUNS = LEAF_PILE_SHAPES.map(compileLeafPile);
const COMPACT_LEAF_PILE_RUNS = COMPACT_LEAF_PILE_SHAPES.map(compileLeafPile);
const TWIG_MARKS = [
  [[0, 0], [1, 0], [2, -1], [3, -1]],
  [[0, 1], [1, 0], [2, 0], [3, -1]],
  [[0, 0], [1, 0], [2, -1], [3, -1], [2, 1]],
  [[0, -1], [1, -1], [2, 0], [3, 0], [1, 1]],
];

function drawGroundTraces(ctx, cell, px, py, tile, h, groundColor, groundLeaves = true) {
  const centerX = px + Math.floor(tile / 2), centerY = py + Math.floor(tile / 2);
  const footprints = clamp(finite(cell.footprints), 0, 1);
  if (footprints > 0.045) {
    const tint = footprints >= 0.3 ? '#8c8c6d' : mixColor('#a6a281', '#8c8c6d', clamp((footprints - 0.045) / (0.3 - 0.045), 0, 1));
    // 実際に踏まれたセルだけに二つの跡を残す。向きは描画用ハッシュで固定する。
    const vertical = h % 2 === 0;
    rect(ctx, tint, centerX - 2, centerY - 1, vertical ? 1 : 2, vertical ? 2 : 1);
    rect(ctx, tint, centerX + 1, centerY + 1, vertical ? 1 : 2, vertical ? 2 : 1);
  }
  const litter = groundLeaves ? clamp(finite(cell.litter), 0, 1) : 0;
  const pileStage = litter < 0.3 ? -1 : Math.min(4, Math.floor((litter - 0.3 + 1e-9) / 0.16));
  for (let i = 0; i < (litter >= 0.3 ? 0 : 3); i += 1) {
    const leafHash = hash(i, 31, h);
    // 出現順は量と固定ハッシュだけで決め、採集可能な0.16なら最初の片を必ず残す。
    const threshold = [0.03, 0.38, 0.72][i] + [0.1, 0.16, 0.14][i] * (leafHash >>> 24) / 255;
    if (litter < threshold) continue;
    const x = px + 1 + leafHash % Math.max(1, tile - 3);
    const y = py + 1 + (leafHash >>> 8) % Math.max(1, tile - 3);
    const color = mixColor(groundColor, ['#bfa36c', '#b48c5d', '#cfb77b'][leafHash % 3], 0.35 + litter * 0.65);
    for (const [dx, dy] of LEAF_MARKS[(leafHash >>> 20) % LEAF_MARKS.length]) {
      rect(ctx, color, clamp(x + Math.round(dx * (1 + (materialForm(cell, 'leafWidth') - 0.5) * 1.2)), px, px + tile - 1), y + dy);
    }
  }
  if (litter >= 0.3) {
    // 自然の集積も寄せた葉も同量なら同形。5段階は同じ基点で広がり、セル外へ出ない。
    const pileHash = hash(0, 31, h), compact = tile < 12;
    const shape = (compact ? COMPACT_LEAF_PILE_RUNS : LEAF_PILE_RUNS)[pileStage];
    const half = shape.width / 2, maximumHeight = compact ? 4 : 5;
    const cx = px + clamp(1 + pileHash % Math.max(1, tile - 3), half, tile - half);
    const cy = py + clamp(1 + (pileHash >>> 8) % Math.max(1, tile - 3), maximumHeight - 2, tile - 2);
    const colors = {
      s: mixColor(groundColor, '#796640', 0.40 + litter * 0.22),
      b: mixColor(groundColor, '#b39b5f', 0.55 + litter * 0.3),
      l: mixColor(groundColor, '#d5bd80', 0.55 + litter * 0.3),
    };
    for (const run of shape.runs) {
      const dx = pileHash & 1 ? run.mirrorX : run.x;
      const leafScale = 1 + (materialForm(cell, 'leafWidth') - 0.5) * 0.5;
      const start = Math.round(cx + (-half + dx) * leafScale);
      const end = Math.round(cx + (-half + dx + run.width) * leafScale);
      rect(ctx, colors[run.mark], Math.max(px, start), cy + 2 - maximumHeight + run.y,
        Math.max(1, Math.min(px + tile, end) - Math.max(px, start)), 1);
    }
  }
  const twigs = clamp(finite(cell.twigs), 0, 1);
  const twigHash = hash(0, 43, h);
  if (twigs >= 0.04 + 0.1 * (twigHash >>> 24) / 255) {
    const x = px + 1 + twigHash % Math.max(1, tile - 5);
    const y = py + 2 + (twigHash >>> 8) % Math.max(1, tile - 4);
    const color = mixColor(groundColor, '#827151', 0.4 + twigs * 0.6);
    // 多い枝は同じ一本のそばへ重ねる。compactの厚い葉山では下の片を隠す。
    // 葉山の新段階とは切り離し、旧0.66境界の丸めと小枝の表示を保つ。
    const hidesExtraTwigs = litter >= 0.3 && Math.floor((litter - 0.3 + 1e-9) / 0.18) >= 2;
    if (tile >= 12 || !hidesExtraTwigs) {
      const direction = twigHash & 1 ? 1 : -1;
      if (twigs >= 0.5 + 0.1 * (twigHash >>> 12 & 255) / 255) {
        rect(ctx, color, x, y + 2 * direction, 2, 1);
        rect(ctx, color, x + 2, y + direction);
      }
      if (twigs >= 0.82 + 0.1 * (twigHash >>> 4 & 255) / 255) {
        rect(ctx, color, x + 1, y - 2 * direction, 2, 1);
        rect(ctx, color, x + 3, y - direction);
      }
    }
    // 同じT字を反復せず、短い枝の形と向きを位置に固定する。
    for (const [dx, dy] of TWIG_MARKS[(twigHash >>> 20) % TWIG_MARKS.length]) {
      rect(ctx, color, x + dx, clamp(y + Math.round(dy * (1 + (materialForm(cell, 'branchSpread') - 0.5) * 2)), py, py + tile - 1));
    }
  }
}

function drawAbandonedNest(ctx, nest, tile, groundColor) {
  if (!nest || !Number.isFinite(nest.x) || !Number.isFinite(nest.y)) return;
  if (!(nest.leaves > 0 || nest.twigs > 0)) return;
  const geometry = nestGeometry(nest, tile);
  const { x, y, leaves, twigs, extraTwigs, extraLeaves, rims, furnishings } = geometry;
  const unit = tile / 12;
  const aspect = 1 + (architectureValue(nest, 'aspect') - 0.5) * 0.22;
  const weave = (architectureValue(nest, 'weave') - 0.5) + (materialForm(nest, 'branchSpread') - 0.5) * 0.5;
  const twigColor = mixColor(groundColor, '#827151', 0.25 + Math.min(twigs, 1) * 0.45 + extraTwigs * 0.1);
  const leafTint = 0.25 + Math.min(leaves, 1) * 0.45 + extraLeaves * 0.1;
  const leafColors = ['#b1a474', '#8f9561'].map(color => mixColor(groundColor, color, leafTint));
  const leafLight = mixColor(groundColor, '#b5b77d', 0.2 + Math.min(leaves, 1) * 0.35 + extraLeaves * 0.1);
  // 場所ごとの片の位置を保ち、材料が減ると片が順に消える低い跡にする。
  // 現役寝床の明るい敷面や厚みは残さず、根元の地色へ近づけて風化を示す。
  for (let i = 0; i < Math.ceil(twigs * 11); i += 1) {
    const h = hash(i, nest.y, nest.x);
    // 1までの既存の片を保ち、追加された実材は外側へ残す。低い散材のまま風化する。
    const span = i < 11 ? 25 : 45;
    const lx = x + ((h % span) - Math.floor(span / 2)) * unit * aspect;
    const ly = y + (((h >>> 6) % 5) - 2) * unit;
    const shift = Math.round(weave * 3);
    if (shift === 0) rect(ctx, twigColor, lx, ly, 4 * unit, 1);
    else treeLine((px, py) => rect(ctx, twigColor, px, py), { x: lx, y: ly }, { x: lx + 3 * unit, y: ly + shift });
  }
  for (let i = 0; i < Math.ceil(leaves * 17); i += 1) {
    const h = hash(i, nest.y + 17, nest.x);
    const span = i < 17 ? 25 : 45;
    const lx = x + ((h % span) - Math.floor(span / 2)) * unit * aspect;
    const ly = y + (((h >>> 6) % 6) - 3) * unit;
    const leafWidth = materialLeafWidth(nest, 3, h);
    rect(ctx, leafColors[i % 2], lx, ly, leafWidth * unit, 1);
    if (unit === 1) rect(ctx, leafLight, lx + 1, ly + 1, Math.max(1, leafWidth - 1), 1);
  }
  // 補修した縁の位置は旧居にも残る。風化した実在量に応じて線を短くする。
  for (let side = 0; side < 4; side++) {
    const count = Math.floor(rims[side] * Math.min(1, twigs + leaves) * 5);
    for (let i = 0; i < count; i++) {
      const dx = side === 1 ? 13 : side === 3 ? -13 : (i - 2) * 3;
      const dy = side === 0 ? -4 : side === 2 ? 4 : i - 2;
      rect(ctx, twigs > leaves ? twigColor : leafColors[0], x + dx * unit * aspect, y + dy * unit, 2, 1);
    }
  }
  // 旧居にも実在する部位を残す。散材と同じ量を二重に描かず、地色へ沈める。
  if (!(furnishings.pillow || furnishings.mat || furnishings.frame || furnishings.decor || furnishings.roof)) return;
  const faded = {};
  for (const part in NEST_COLORS) faded[part] = mixColor(groundColor, NEST_COLORS[part], 0.52);
  geometry.thickness = 0;
  drawNestRoof(ctx, nest, geometry, faded, true);
  drawNestFurnishings(ctx, nest, geometry, faded, true);
}

function nestGeometry(nest, tile) {
  const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
  const material = baseNestMaterials(nest), furnishings = furnishingsOf(nest);
  const leaves = clamp(finite(material.leaves), 0, NEST_MATERIAL_CAPACITY), twigs = clamp(finite(material.twigs), 0, NEST_MATERIAL_CAPACITY);
  const baseLeaves = Math.min(leaves, 1), baseTwigs = Math.min(twigs, 1);
  const extraLeaves = Math.max(0, leaves - 1) / (NEST_MATERIAL_CAPACITY - 1);
  const extraTwigs = Math.max(0, twigs - 1) / (NEST_MATERIAL_CAPACITY - 1);
  // 本体44pxと同様に両モードで寸法を保つ。根元だけを世界のセルへ合わせる。
  const baseThickness = Math.round(baseLeaves * 3 + baseTwigs * 2 + extraLeaves * 4);
  const thickness = baseThickness + Math.round(furnishings.loft * Math.min(1, leaves) * 2);
  const aspect = 1 + (architectureValue(nest, 'aspect') - 0.5) * 0.22;
  const leafRadius = Math.round((7 + Math.round(baseLeaves * 6 + baseTwigs * 3 + extraLeaves * 5 + extraTwigs * 2)) * aspect);
  const radius = Math.round((10 + Math.round(baseLeaves * 3 + baseTwigs * 3 + extraLeaves * 3 + extraTwigs * 5)) * aspect);
  // 厚みは上へ伸ばす。狭幅の最下段でも根元から下は7pxまで収まる。
  const depth = Math.min(7, Math.max(1, Math.round((3 + Math.floor(baseThickness / 2)) / aspect)));
  const rims = rimValues(nest);
  const rimHeight = Math.ceil(Math.max(...rims) * Math.min(1, leaves + twigs) * 5);
  const sideReach = furnishings.decor > 0 || furnishings.frame > 0 || furnishings.pillow > 0 || furnishings.roof > 0 ? 26 : 0;
  return { x, y, leaves, twigs, extraLeaves, extraTwigs, thickness, radius, leafRadius, depth, furnishings, rims,
    left: x - Math.max(radius + 2, sideReach), right: x + Math.max(radius + 3, sideReach),
    top: y - thickness - Math.max(depth + 2 + rimHeight, furnishings.frame > 0 ? 12 : 7,
      furnishings.roof > 0 ? 10 + Math.round(Math.min(1, furnishings.frame / 0.24) * 29) : 0),
    bottom: y + Math.max(depth + 2, furnishings.mat > 0 ? 8 : 0) };
}

const NEST_COLORS = Object.freeze({
  base: '#586643', cushion: '#bb9558', top: '#e8be71', topLight: '#ffe099',
  layer: '#a4b15a', layerShade: '#778a49', leaf: '#81ad53', leafShade: '#426948',
  leafFold: '#608a48', leafLight: '#c1d86a', leafTip: '#e2e98a',
  twig: '#8e5839', twigLight: '#d08c4b', weave: '#664236', weaveLight: '#b97641', weaveTip: '#efb865',
});

// 居心地にも使う根元の実水量を読む。雨や過去の経験だけで寝床を濡らさない。
function nestColors(puddle) {
  const wet = clamp(finite(puddle), 0, 1);
  if (wet === 0) return NEST_COLORS;
  const colors = {};
  for (const part in NEST_COLORS) {
    // 濡れても葉の重なりの明暗は残す。光点を足さず既存の明るい部分だけを青灰へ寄せる。
    const highlight = part === 'topLight' || part === 'leafLight' || part === 'leafTip' || part === 'weaveTip';
    const damp = highlight ? '#879e91' : part.startsWith('twig') || part.startsWith('weave') ? '#5c5946' : '#4b6259';
    colors[part] = mixColor(NEST_COLORS[part], damp, wet * 0.55);
  }
  return colors;
}

/** 葉を重ねた開いた屋根。枝が失われた分だけ低く垂れ、残った葉を無償の支柱で持ち上げない。 */
function drawNestRoof(ctx, nest, geometry, colors, abandoned = false) {
  const { x, y, thickness, furnishings: f } = geometry;
  if (!(f.roof > 0)) return;
  const amount = f.roof / FURNISHING_CAPACITY.roof;
  const support = Math.min(1, f.frame / 0.24);
  const rise = Math.round(support * (abandoned ? 8 : 29));
  const eave = y - thickness - 3 - rise;
  if (support > 0) {
    for (let side = -1; side <= 1; side += 2) {
      const px = x + side * 21;
      rect(ctx, colors.weave, px - 1, eave + 2, 3, rise + 3);
      if (rise > 0) rect(ctx, colors.twig, px - 1, eave + 5, 2, rise);
      if (rise > 5) {
        rect(ctx, colors.twigLight, px - 1, eave + 7, 1, rise - 5);
        const knot = eave + Math.round(rise * .65);
        rect(ctx, colors.weave, px, knot, 1, 2);
        rect(ctx, colors.twigLight, px - 2, knot - 1, 2);
        rect(ctx, colors.weave, px - 2, eave + rise + 4, 5);
        rect(ctx, colors.twig, px - 2, eave + rise + 3, 4);
        rect(ctx, colors.twigLight, px - 2, eave + 6, 5);
        rect(ctx, colors.weaveTip, px - 2, eave + 5, 3);
      }
      treeLine((lx, ly) => rect(ctx, colors.weave, lx, ly),
        { x: px - side * 5, y: eave + 4 }, { x: px, y: eave + Math.min(10, rise + 3) });
    }
    rect(ctx, colors.weave, x - 23, eave + 3, 47, 2);
    rect(ctx, colors.twigLight, x - 23, eave + 3, 46);
    for (let side = -1; side <= 1; side += 2) treeLine((px, py) => {
      rect(ctx, colors.twigLight, px, py);
      rect(ctx, colors.twig, px, py + 1);
    }, { x: x + side * 23, y: eave + 3 }, { x, y: eave - Math.round(2 + support * 4) });
  }
  // 棟から左右へ葺く。外側の葉から描き、隣の葉の下に縁を差し込む。
  for (let i = Math.ceil(amount * 12) - 1; i >= 0; i--) {
    const side = i % 2 ? 1 : -1, dx = Math.floor(i / 2) * 4 + 2;
    const ridge = Math.round((1 - dx / 26) * (2 + support * 4));
    const h = hash(i, nest.x + 37, nest.y), width = materialLeafWidth(nest, 4, h);
    const px = x + dx * side, py = eave - ridge;
    const drop = 5 + Math.round(ridge * .6) + h % 3;
    const tip = px + side;
    rect(ctx, colors.leafShade, px - 3, py + 1, 7, drop - 3);
    rect(ctx, colors.leafShade, tip - 2, py + drop - 2, 5);
    rect(ctx, colors.leafShade, tip - 1, py + drop - 1, 3);
    rect(ctx, colors.leafShade, tip, py + drop);
    rect(ctx, colors.leafFold, px - 3, py + 1, 6, drop - 3);
    rect(ctx, colors.leafFold, tip - 1, py + drop - 2, 3);
    rect(ctx, colors.leaf, tip, py + drop - 3, 1, 2);
    rect(ctx, colors.leaf, tip - side, py + drop - 4, 1, 2);
    // 短い上段の葉を斜めに重ね、軒先の葉先と色を分ける。
    rect(ctx, colors.leaf, px - 3, py, 6, 3);
    rect(ctx, colors.leafShade, tip - 2, py + 3, 4);
    rect(ctx, colors.leafFold, tip - 1, py + 3, 3);
    rect(ctx, colors.leaf, tip, py + 3, 2);
    rect(ctx, colors.leafLight, px - 2, py - 1, Math.min(5, width), 2);
    rect(ctx, colors.leafTip, px - 1, py - 1, 2);
    rect(ctx, colors.leafLight, px, py + 1, 2);
    rect(ctx, colors.leafLight, tip, py + 2);
  }
}

const FRAME_POSITIONS = [-20, 20, -15, 15, -10, 10, -5, 5, 0];

/** 部位は敷面から配分した実材料だけで描く。保存状態から読み、装飾用の抽選をしない。 */
function drawNestFurnishings(ctx, nest, geometry, colors, abandoned = false) {
  const { x, y, thickness, furnishings: f } = geometry;
  const pillow = f.pillow / FURNISHING_CAPACITY.pillow, mat = f.mat / FURNISHING_CAPACITY.mat;
  const frame = f.frame / FURNISHING_CAPACITY.frame, decor = f.decor / FURNISHING_CAPACITY.decor;
  const order = abandoned ? f.order * 0.5 : f.order, loft = abandoned ? f.loft * 0.25 : f.loft;
  // 上側の短い枝は外周から少しずつ組まれる。両寸法とも本体と同じ論理px寸法に保つ。
  const bend = Math.round((materialForm(nest, 'branchSpread') - 0.5) * 2);
  for (let i = 0; i < Math.ceil(frame * FRAME_POSITIONS.length); i++) {
    const dx = FRAME_POSITIONS[i];
    const py = y - thickness - (Math.abs(dx) > 15 ? 4 : 5);
    const height = abandoned ? 2 : 3;
    rect(ctx, colors.weave, x + dx - 1, py - height, 3, height + 3);
    rect(ctx, colors.twigLight, x + dx - 1, py - height, 2, height + 1);
    const tilt = Math.round((1 - order) * ((i % 3) - 1)) + bend;
    treeLine((px, ly) => rect(ctx, colors.weave, px, ly),
      { x: x + dx - 3, y: py + tilt }, { x: x + dx + 3, y: py - 1 });
    rect(ctx, colors.twig, x + dx - 2, py - height + 1, 5, 1);
    rect(ctx, colors.weaveLight, x + dx - 1, py - 1, 3, 1);
    rect(ctx, colors.weaveTip, x + dx - 1, py - height, 2);
  }
  // 足元の敷物は世界下端でも切れない高さに納める。数本ずつ編まれ、欠けも同じ順で現れる。
  for (let i = 0; i < Math.ceil(mat * 6); i++) {
    const shift = Math.round((1 - order) * (i % 2 ? 1 : -1));
    const py = y + 2 + i;
    rect(ctx, colors.weave, x - 7 + shift, py, 15);
    if (i < 5) {
      rect(ctx, colors.twigLight, x - 6 + shift, py, 13);
      for (let j = -4; j <= 4; j += 2) {
        rect(ctx, (i + j / 2) % 2 ? colors.weaveTip : colors.weaveLight, x + j, py, 2);
      }
    }
  }
  if (pillow > 0) {
    const radius = Math.max(1, Math.round(pillow * 8));
    const height = Math.max(1, Math.round(pillow * (2 + loft * 3)));
    const px = x - 16, py = y - thickness - 2;
    ellipse(ctx, colors.leafShade, px, py, radius + 1, 2);
    rect(ctx, colors.leafFold, px - radius, py - height, radius * 2 + 1, height);
    ellipse(ctx, colors.leaf, px, py - height, radius, Math.max(1, Math.round(height / 2)));
    ellipse(ctx, colors.leafLight, px, py - height - 1, Math.max(1, radius - 2), 1);
    rect(ctx, colors.leafTip, px - Math.floor(radius / 2), py - height - 1, Math.max(1, radius - 2));
    const count = Math.ceil(pillow * 5);
    for (let i = 0; i < count; i++) {
      const h = hash(i, nest.x + 83, nest.y), spread = Math.max(1, radius * 2 - 2);
      const dx = h % spread - Math.floor(spread / 2);
      const dy = Math.round((1 - order) * (((h >>> 7) % 3) - 1));
      rect(ctx, colors.leafFold, px + dx, py - height + 1 + dy, Math.min(radius, materialLeafWidth(nest, 3, h)), 1);
    }
  }
  // 左右の葉束は敷面より外へ置き、ぴかりんが寝ていても端が見える。飾り0では1枚も出さない。
  for (let i = 0; i < Math.ceil(decor * 6); i++) {
    const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    const h = hash(i, nest.y + 71, nest.x), leafWidth = materialLeafWidth(nest, 3, h);
    const px = x + side * (22 - row), py = y - thickness - 2 - row * 2;
    const dy = Math.round((1 - order) * ((h >>> 10) % 3 - 1));
    const tip = px + side * 2;
    rect(ctx, colors.leafShade, px - 2, py + dy, 5, 2);
    rect(ctx, colors.leafShade, tip - 1, py - 1 + dy, 3, 2);
    rect(ctx, colors.leaf, px - Math.floor(leafWidth / 2), py + dy, leafWidth);
    rect(ctx, colors.leafLight, tip - 1, py - 1 + dy, 2);
    rect(ctx, colors.leafTip, tip, py - 2 + dy);
  }
}

const RIM_X = [1, .84, .48, 0], RIM_Y = [0, .54, .88, 1];

// 縁を四分して両脇から編む。追加の枝は一段低く重ね、敷面のない枝組みでも中央を開けておく。
function drawTwigRim(ctx, nest, geometry, colors) {
  const { x, y, radius, depth, twigs, extraTwigs, thickness } = geometry;
  const bend = Math.round((architectureValue(nest, 'weave') + materialForm(nest, 'branchSpread') - 1) * 2);
  const pieces = Math.round(Math.min(1, twigs) * 12);
  const reach = Math.round(radius * Math.min(1, .36 + 1.8 * twigs));
  for (let i = pieces + Math.floor(extraTwigs * 12 + 1e-9) - 1; i >= 0; i--) {
    const side = i % 2 ? 1 : -1, front = i % 4 < 2 ? 1 : -1;
    const part = Math.floor(i % 12 / 4), row = i >= 12 ? 1 : 0;
    const lineY = y - thickness + row * Math.min(3, thickness);
    const startX = Math.round((reach - row) * RIM_X[part]), endX = Math.round((reach - row) * RIM_X[part + 1]);
    const arc = Math.max(depth - 1, 4);
    const startY = Math.round(arc * RIM_Y[part]), endY = Math.round(arc * RIM_Y[part + 1]);
    const steps = Math.max(1, startX - endX, endY - startY);
    for (let step = 0; step <= steps; step++) {
      const px = x + side * (startX - Math.round((startX - endX) * step / steps));
      const py = lineY + front * (startY + Math.round((endY - startY) * step / steps));
      rect(ctx, colors.weave, px, py - 1, 1, 3);
      rect(ctx, row || side > 0 ? colors.weaveLight : colors.twigLight, px, py);
    }
    const tieX = x + side * (startX - 2), tieY = lineY + front * startY;
    rect(ctx, colors.twig, tieX, tieY + 1);
    rect(ctx, colors.twig, tieX - Math.round(bend / 2), tieY);
    rect(ctx, colors.weaveTip, tieX - bend - (side > 0 ? 1 : 0), tieY - 1, 2);
  }
}

function drawNest(ctx, nest, tile, colors, decoration) {
  if (!nest || !Number.isFinite(nest.x) || !Number.isFinite(nest.y)) return;
  const geometry = nestGeometry(nest, tile);
  const { x, y, leaves, twigs, thickness, radius, leafRadius, depth, furnishings, rims } = geometry;
  if (decoration) {
    const px = x + Math.min(radius - 2, 24), py = y - thickness - 7;
    rect(ctx, '#52743a', px, py + 2, 1, 5);
    rect(ctx, '#81a951', px + 1, py + 3, 3, 2);
    const light = mixColor(decoration.color, '#fff7dd', .6);
    rect(ctx, mixColor(decoration.color, '#8b4643', .4), px - 2, py, 5, 3);
    rect(ctx, decoration.color, px - 3, py - 1, 7, 3);
    rect(ctx, decoration.color, px - 1, py - 3, 3, 7);
    rect(ctx, light, px - 1, py - 3, 2);
    rect(ctx, light, px - 3, py - 1, 2);
    rect(ctx, '#c6803c', px - 1, py, 3, 2);
    rect(ctx, '#fff4aa', px - 1, py - 1, 2, 2);
  }
  if (!(nest.leaves > 0 || nest.twigs > 0)) return;
  if (leaves >= 0.04) {
    // 葉がない枝組みへ敷面を補わない。少量は薄く狭く、実際の葉が重なると厚い面になる。
    const spread = Math.min(1, leaves / 0.24), cushionRadius = Math.max(2, Math.round(leafRadius * spread));
    const cushionDepth = Math.max(1, Math.round(depth * spread));
    const surface = y - thickness;
    ellipse(ctx, colors.base, x, y, cushionRadius, cushionDepth);
    const flat = Math.floor(cushionRadius / 3);
    rect(ctx, colors.base, x - flat, y + cushionDepth, 2 * flat + 1);
    // 葉の層を下から曲面に沿って重ね、敷面と底の隙間を埋める。
    for (let row = thickness; row > 0; row -= 3) {
      const span = Math.max(2, cushionRadius - Math.floor(row / 3));
      const cy = surface + row - 1;
      ellipse(ctx, colors.layerShade, x, cy, span, cushionDepth);
      for (let dx = -span + 2; dx <= span - 2; dx += 5) {
        const ly = cy + Math.round(cushionDepth * Math.sqrt(1 - (dx / span) ** 2));
        rect(ctx, colors.leafShade, x + dx - 2, ly - 1, 4);
        rect(ctx, colors.layer, x + dx - 1, ly - 2, 4);
      }
    }
    ellipse(ctx, colors.leafFold, x, surface, cushionRadius, cushionDepth);
    ellipse(ctx, colors.cushion, x, surface, cushionRadius - 1, Math.max(1, cushionDepth - 1));
    if (leaves >= 0.12) {
      ellipse(ctx, colors.top, x, surface, Math.max(2, cushionRadius - 3), Math.min(4, cushionDepth));
      ellipse(ctx, colors.topLight, x - 1, surface - 1, Math.max(1, cushionRadius - 6), Math.min(2, cushionDepth));
    }
  }
  for (let i = 0; i < Math.round(leaves * 17); i += 1) {
    const h = hash(i, nest.y, nest.x);
    const looseX = -leafRadius + 2 + h % Math.max(1, leafRadius * 2 - 6);
    const neatX = -leafRadius + 3 + (i * 5 % Math.max(1, leafRadius * 2 - 7));
    const looseY = -3 + (h >>> 6) % 7, neatY = i % 3 - 1;
    const lx = x + Math.round(looseX + (neatX - looseX) * furnishings.order);
    const ly = y - thickness + Math.round(looseY + (neatY - looseY) * furnishings.order);
    const leafWidth = materialLeafWidth(nest, 4, h);
    rect(ctx, i % 3 ? colors.layer : colors.leaf, lx, ly, leafWidth);
    rect(ctx, i % 3 ? colors.leafTip : colors.leafLight, lx + 1, ly - 1, Math.max(1, leafWidth - 2));
    rect(ctx, colors.layerShade, lx + (i % 2), ly + 1, leafWidth - 1);
  }
  drawTwigRim(ctx, nest, geometry, colors);
  const supply = Math.min(1, (leaves + twigs) / 1.2);
  for (let side = 0; side < 4; side++) {
    const lift = Math.round(rims[side] * supply * 5);
    if (!lift) continue;
    const width = Math.max(2, Math.round(radius * Math.min(1, (leaves + twigs) / 0.8)));
    // 敷面の曲線に沿う短い材を積み、横一線の壁を浮かせない。
    const extent = side % 2 ? Math.max(1, Math.floor(depth / 2)) : Math.floor(width / 2);
    for (let offset = -extent; offset <= extent; offset++) {
      const arc = Math.sqrt(Math.max(0, 1 - (offset / (side % 2 ? depth : radius)) ** 2));
      const px = side === 1 ? x + Math.round(radius * arc) - 1
        : side === 3 ? x - Math.round(radius * arc) : x + offset;
      const py = y - thickness + (side % 2 ? offset : Math.round((side === 0 ? -1 : 1) * depth * arc));
      const top = py - lift + ((offset + extent) % 5 === 0 ? 1 : 0);
      if (leaves > 0.04) {
        rect(ctx, colors.layerShade, px, top, side % 2 ? 2 : 1, py - top + 1);
        rect(ctx, colors.leafLight, px, top, side % 2 ? 2 : 1, 1);
      }
      if (twigs > 0.04) for (let row = 1; row < lift; row += 2)
        rect(ctx, colors.twig, px, top + row, side % 2 ? 2 : 1, 1);
    }
  }
  drawNestFurnishings(ctx, nest, geometry, colors);
}

/** 元の根元を残す低い折れ幹。横材は固定方向の先端から短くなる。 */
function drawDeadwood(ctx, wood, world, tile, groundColor) {
  if (!Number.isInteger(wood.x) || !Number.isInteger(wood.y)) return;
  const remaining = clamp(finite(wood.remaining), 0, 1);
  const growth = clamp(finite(wood.growth), 0, 1);
  if (remaining <= 0 || growth <= 0) return;
  const shape = finite(wood.shape) >>> 0, unit = tile / 12;
  const x = Math.round((wood.x + 0.5) * tile), y = Math.round((wood.y + 0.7) * tile);
  const direction = (shape >>> 6) & 1 ? 1 : -1;
  const fullLength = Math.round((6 + growth * (8 + shape % 4)) * unit * (1 + (inherited(wood, 'height') - 0.5) * 0.3));
  const length = Math.round(fullLength * Math.sqrt(remaining));
  const branchAt = Math.max(3, Math.round(fullLength * (0.48 + ((shape >>> 10) % 3) * 0.08)));
  const thickness = Math.max(1, Math.round((1 + growth * 2) * unit * Math.sqrt(remaining)));
  const stumpHeight = Math.max(1, Math.round((3 + growth * 4) * unit * Math.sqrt(remaining)));
  const stumpWidth = thickness;
  const fade = (1 - remaining) * .7;
  const bark = mixColor('#624533', groundColor, fade);
  const grain = mixColor('#9d653e', groundColor, fade);
  const cut = mixColor('#e2a760', groundColor, fade);
  // 岸・地図端を越える部分だけ切る。乱数や世界状態、描画キャッシュは増やさない。
  const paint = (color, px, py, width, height = 1) => {
    const left = Math.max(0, px), right = Math.min(world.width * tile, px + width);
    const top = Math.max(0, py), bottom = Math.min(world.height * tile, py + height);
    if (right <= left || bottom <= top) return;
    ctx.fillStyle = color;
    for (let row = top; row < bottom; row++) {
      for (let start = left; start < right;) {
        const cellX = Math.floor(start / tile), end = Math.min(right, (cellX + 1) * tile);
        const cell = world.tiles[Math.floor(row / tile) * world.width + cellX];
        if (cell?.terrain === 'land') ctx.fillRect(start, row, end - start, 1);
        start = end;
      }
    }
  };
  // 枝は旧木部の下へ描く。微小な子の出生だけで主枝の投影線を出さない。
  const structure = structureBlend(wood);
  if (structure > 0 && remaining > 0.08) {
    const segments = branchSegments(wood), baseZ = segments[0].from.z;
    const project = point => ({
      x: x + direction * fullLength * 0.45
        + (direction * fullLength * (point.z - baseZ) * 0.65 + point.y * unit * 1.5) * structure,
      y: y - thickness + point.x * unit * 2.2 * structure,
    });
    const lines = segments.map(segment => ({ parent: segment.parent,
      from: project(segment.from), to: project(segment.to) }));
    const extent = Math.max(0, ...lines.filter(line => line.parent >= 0)
      .map(line => Math.max(Math.abs(line.to.x - line.from.x), Math.abs(line.to.y - line.from.y))));
    if (extent >= 0.5) for (const { from, to } of lines) {
      if (Math.round(from.x) === Math.round(to.x) && Math.round(from.y) === Math.round(to.y)) continue;
      treeLine((px, py) => {
        if (Math.abs(px - x) <= length) paint(bark, px, py, 1);
      }, from, to);
    }
  }
  const stumpLeft = x - stumpWidth + 1;
  if (remaining > 0.2) {
    const end = x + direction * (length + 1);
    paint('rgba(57,83,48,0.18)', Math.min(stumpLeft, end), y + 1,
      Math.max(x + stumpWidth, end + 1) - Math.min(stumpLeft, end));
  }
  for (let step = 1; step <= length; step++) {
    // 低い二段の傾きと折れ端も、元のshapeと最大長に固定する。
    const rise = Math.floor(step * 2 / (fullLength + 1));
    const top = y - thickness - rise + 1;
    const px = x + direction * step;
    paint(bark, px, top, 1, thickness);
    if (thickness > 1) {
      paint(grain, px, top, 1, thickness - 1);
      if (step === length || (step + shape) % 5 < 3) paint(cut, px, top, 1);
    }
    if (step === branchAt && thickness > 1) {
      paint(bark, px, top - 1, 1, 2);
      if (remaining > 0.55) paint(bark, x + direction * (step + 1), top - 2, 1, 2);
    }
  }
  // 切り口を幹の上に残し、根張りも幹と同じ比率で小さくする。
  const top = y - stumpHeight + 1;
  paint(bark, stumpLeft, top, stumpWidth * 2 - 1, stumpHeight);
  if (stumpHeight > 2 && stumpWidth > 1) {
    paint(bark, stumpLeft - 1, y, stumpWidth * 2 + 1);
    paint(grain, stumpLeft, top + 1, stumpWidth, stumpHeight - 2);
    paint(cut, stumpLeft, top, stumpWidth * 2 - 2);
    paint(grain, stumpLeft - 1, y - 1, 2);
    if (stumpWidth > 2) {
      paint(grain, stumpLeft + 1, top - 1, 3);
      paint(cut, stumpLeft + 1, top + 2, 1, 2);
      paint(grain, x + 1, y - 2, 1, 3);
    }
  }
}

function treeGeometry(tree, tile, foliage = 1) {
  const growth = clamp(finite(tree.growth, 1), 0, 1);
  const vitality = clamp(finite(tree.vitality, 1), 0, 1);
  const unit = tile / 12;
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const height = Math.round((12 + growth * (27 + shape % 7)) * unit * (1 + (inherited(tree, 'height') - 0.5) * 0.30));
  const width = Math.round((7 + growth * (13 + (shape >>> 4) % 5)) * unit * (1 + (inherited(tree, 'branchSpread') - 0.5) * 0.24));
  return {
    x: Math.round((tree.x + 0.5) * tile),
    y: Math.round((tree.y + 0.7) * tile),
    growth, vitality, height, width,
    leafWidth: Math.max(3, Math.round(width * (0.66 + vitality * 0.34) * (0.18 + clamp(foliage, 0, 1) * 0.82) * (1 + (inherited(tree, 'leafWidth') - 0.5) * 0.16))),
    // 配置の基準幅は保ち、衰弱で減る葉量だけを別に扱う。回復時も同じ枝へ戻る。
    leafScale: Math.sqrt(clamp((vitality - 0.035) / (0.55 - 0.035), 0, 1)),
  };
}

function affineEllipse(ctx, color, cx, cy, rx, ry, matrix) {
  const { a, b, c, d } = matrix;
  const xx = a*a*rx*rx + b*b*ry*ry, xy = a*c*rx*rx + b*d*ry*ry, yy = c*c*rx*rx + d*d*ry*ry;
  if (yy <= 0) return;
  const height = Math.floor(Math.sqrt(yy)), horizontal = Math.max(0, xx - xy*xy/yy);
  ctx.fillStyle = color;
  cx = Math.round(cx); cy = Math.round(cy);
  // 2×2共分散から横切片を求め、整数の水平線だけで描く。
  for (let y = -height; y <= height; y++) {
    const middle = xy/yy*y, half = Math.sqrt(horizontal * Math.max(0, 1 - y*y/yy));
    const left = Math.ceil(cx + middle - half), right = Math.floor(cx + middle + half);
    if (right >= left) ctx.fillRect(left, cy + y, right - left + 1, 1);
  }
}

// 共通の子の相対座標をx=1倍/y=半分、z=高さとして投影。主枝のアンカーは旧木部を保持する。
function structuredTreeGeometry(tree, tile, foliage = 1, visualTime = 0, rainy = false) {
  const blend = structureBlend(tree);
  if (blend === 0) return null;
  const segments = branchSegments(tree), children = segments.filter(segment => segment.parent >= 0);
  // まだ子の端点が半画素にも届かない間は、色だけでなく遮蔽の旧経路も保つ。
  const extent = Math.max(0, ...children.map(segment => Math.max(Math.abs(segment.to.x - segment.from.x),
    Math.abs((segment.to.y - segment.from.y)*.5 - (segment.to.z - segment.from.z))) * tile));
  if (extent < .5) return null;
  const base = treeGeometry(tree, tile, foliage), shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const leafY = base.y - base.height + Math.round(base.width*.55);
  const sway = breeze(visualTime, (shape % 101)/17, rainy), cx = base.x + sway, lean = ((shape >>> 12) % 5) - 2;
  const sides = [0, 1].map(parent => {
    const side = { dx: 0, dy: 0, up: 0 };
    for (const child of children) if (child.parent === parent) {
      const dx = child.to.x - child.from.x, dy = (child.to.y - child.from.y)*.5 - (child.to.z - child.from.z);
      side.dx += dx*.5; side.dy += dy*.5; side.up += Math.max(0, -dy)*.5;
    }
    return side;
  });
  const angle = clamp((sides[1].dy - sides[0].dy)*.65, -.28, .28);
  const stretch = Math.exp(clamp((sides[1].dx - sides[0].dx)*.16 - (sides[0].up + sides[1].up)*.18, -.16, .18));
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  // 回転×相反する縦横倍率。det=1なので葉面積を増やさず方向を再配置する。
  const matrix = { a: cosine*stretch, b: -sine/stretch, c: sine*stretch, d: cosine/stretch };
  const pivot = { x: cx, y: leafY + 3 };
  const shift = { x: (sides[0].dx + sides[1].dx)*tile*.45, y: (sides[0].dy + sides[1].dy)*tile*.35 };
  const warp = point => {
    const x = point.x - pivot.x, y = point.y - pivot.y;
    return { x: Math.round(pivot.x + matrix.a*x + matrix.b*y + shift.x),
      y: Math.round(pivot.y + matrix.c*x + matrix.d*y + shift.y) };
  };
  const oldLeaves = [
    ['leavesDark', cx, leafY + 4, base.leafWidth, Math.round(base.leafWidth*.67)],
    ['leaves', cx - Math.round(base.leafWidth*.34), leafY, Math.round(base.leafWidth*.7), Math.round(base.leafWidth*.65)],
    ['leavesLight', cx + Math.round(base.leafWidth*.22) + lean, leafY - 3, Math.round(base.leafWidth*.72), Math.round(base.leafWidth*.65)],
    ['leavesTop', cx - Math.round(base.leafWidth*.25) + lean, leafY - Math.round(base.leafWidth*.42), Math.round(base.leafWidth*.55), Math.round(base.leafWidth*.34)],
  ];
  const fullLeaves = oldLeaves.map(([key, x, y, rx, ry]) => {
    const point = warp({ x, y });
    return [key, point.x, point.y, rx, ry];
  });
  const fruits = Array.from({ length: 6 }, (_, i) => {
    const h = hash(i, 7, shape);
    return warp({ x: cx + Math.round(((h % 100)/100 - .5)*base.leafWidth*1.5),
      y: leafY + Math.round((((h >>> 8) % 100)/100 - .5)*base.leafWidth*.9) });
  });
  const branchLength = Math.round(base.width*(.55 + ((shape >>> 7) % 3)*.07));
  const anchors = [-1, 1].map(side => ({ x: base.x + side*branchLength, y: leafY + 5 - Math.floor(branchLength*.7) }));
  const project = (point, parent) => ({ x: anchors[parent].x + (point.x - segments[parent].to.x)*tile,
    y: anchors[parent].y + (point.y - segments[parent].to.y)*tile*.5 - (point.z - segments[parent].to.z)*tile });
  const lines = children.map(segment => ({ ...segment,
    from: project(segment.from, segment.parent), to: project(segment.to, segment.parent) }));
  const leaves = fullLeaves.map(([key, x, y, rx, ry]) => ({ key, x, y,
    rx: Math.round(rx*base.leafScale), ry: Math.round(ry*base.leafScale) }));
  // 既存rough範囲を包含し、構造経路へ入っただけで候補数を減らさない。
  const halfWidth = Math.max(base.leafWidth*1.2 + 4, base.width*.7 + 1);
  const points = [{ x: base.x - halfWidth, y: leafY - base.leafWidth*1.1 - 4 },
    { x: base.x + halfWidth, y: Math.max(base.y + 1, leafY + base.leafWidth*.7 + 4) },
    ...lines.flatMap(line => [line.from, line.to]), ...fruits.flatMap(point => [point, { x: point.x + 4, y: point.y + 5 }])];
  for (const leaf of leaves) if (leaf.rx > 0 && leaf.ry > 0) {
    const ex = Math.sqrt((matrix.a*leaf.rx)**2 + (matrix.b*leaf.ry)**2) + 4;
    const ey = Math.sqrt((matrix.c*leaf.rx)**2 + (matrix.d*leaf.ry)**2) + 4;
    points.push({ x: leaf.x - ex, y: leaf.y - ey }, { x: leaf.x + ex, y: leaf.y + ey });
  }
  const bounds = { left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)) };
  const lobes = treeCrownLobes(tree, foliage);
  const ground = lobes.reduce((point, lobe) => ({ x: point.x + lobe.x*lobe.weight, y: point.y + lobe.y*lobe.weight }), { x: 0, y: 0 });
  return { ...base, tile, blend, leafY, fullLeaves, leaves, fruits, lines, bounds, sides, matrix, angle, stretch, shift, ground };
}

function individualTreeGeometry(tree, scene, foliage, visualTime, rainy) {
  const base = treeGeometry(tree, scene.tile, foliage);
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const sway = base.growth > .2 ? breeze(visualTime, (shape % 101) / 17, rainy) : 0;
  return fruitTreeGeometry(tree, base, scene, shape, sway, foliage);
}

function drawStructuredTreeShadow(ctx, geometry) {
  const { leafWidth, leafScale, stretch, ground, blend, tile } = geometry;
  const width = geometry.shadowWidth ?? Math.round(leafWidth*leafScale*stretch);
  const height = geometry.shadowHeight ?? Math.max(1, Math.round(Math.max(2, Math.round(leafWidth*.3))*leafScale/stretch));
  if (width > 0) shadow(ctx, geometry.x + 3 + Math.round(ground.x*tile*blend),
    geometry.y + 1 + Math.round(ground.y*tile*.5*blend), width, height);
}

// render一回だけの形。nullも保持し、別世界や次のtickへ履歴を持ち越さない。
function treeShapesForFrame(scene, foliage, time = 0, rainy = false, individual = false) {
  const shapes = new Map();
  return tree => {
    if (!shapes.has(tree)) shapes.set(tree, individual
      ? individualTreeGeometry(tree, scene, foliage, time, rainy)
      : structuredTreeGeometry(tree, scene.tile, foliage, time, rainy));
    return shapes.get(tree);
  };
}

function treeOverlaps(tree, tile, point, foliage, shapeForTree) {
  if (!point || !Number.isFinite(tree.x) || !Number.isFinite(tree.y)) return false;
  const structure = shapeForTree(tree);
  if (structure) return point.x + PIKARIN_SIZE / 2 + 5 > structure.bounds.left
    && point.x - PIKARIN_SIZE / 2 - 5 < structure.bounds.right
    && point.y + 5 > structure.bounds.top && point.y - PIKARIN_ANCHOR.y - 4 < structure.bounds.bottom;
  const { x, y, height, width, leafWidth } = treeGeometry(tree, tile, foliage);
  const leafY = y - height + Math.round(width * 0.55);
  // 葉の傾き・揺れ、枝・幹と本体の仕草も含む大まかな判定。
  // 実際に薄くする範囲は後段の本体画素だけなので、空白に穴は開かない。
  const halfWidth = Math.max(leafWidth * 1.2 + 4, width * 0.7 + 1);
  return Math.abs(point.x - x) < halfWidth + PIKARIN_SIZE / 2 + 5
    && point.y + 5 > leafY - leafWidth * 1.1 - 4
    && point.y - PIKARIN_ANCHOR.y - 4 < Math.max(y + 1, leafY + leafWidth * 0.7 + 4);
}

function drawTree(ctx, tree, tile, visualTime, rainy, palette, foliage, shapeForTree) {
  if (!Number.isFinite(tree.x) || !Number.isFinite(tree.y)) return;
  const structure = shapeForTree(tree);
  if (structure?.clusters) {
    drawFruitTree(ctx, structure, palette, PALETTE);
    structure.fruits.forEach(({ x, y }, i) => drawFruit(ctx, x, y, finite(tree.fruit) - i));
    return;
  }

  const { x, y, growth, vitality, height, width, leafWidth, leafScale } = structure ?? treeGeometry(tree, tile, foliage);
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  // 端点が同じ整数画素の微小な枝は描かない。旧主幹/主枝は後描きで保持する。
  if (structure) for (const line of structure.lines) {
    if (Math.round(line.from.x) !== Math.round(line.to.x) || Math.round(line.from.y) !== Math.round(line.to.y))
      treeLine((px,py)=>rect(ctx,PALETTE.trunk,px,py),line.from,line.to);
  }
  const trunkWidth = growth > 0.6 ? 3 : 2;
  rect(ctx, PALETTE.trunk, x - 1, y - height + 4, trunkWidth, height - 3);
  rect(ctx, PALETTE.trunkLight, x, y - height + 5, 1, height - 7);
  rect(ctx, PALETTE.trunk, x - 3, y, 7, 1);
  const leafY = structure?.leafY ?? y - height + Math.round(width * 0.55);
  // 枝の分岐位置はshapeから固定し、葉が減った季節に同じ枝が見えるようにする。
  if (growth > 0.2) {
    for (const direction of [-1, 1]) {
      const branchLength = Math.round(width * (0.55 + ((shape >>> 7) % 3) * 0.07));
      for (let step = 1; step <= branchLength; step += 1) {
        const branchY = leafY + 5 - Math.floor(step * 0.7);
        rect(ctx, PALETTE.trunk, x + direction * step, branchY, 1, 2);
        if (step === branchLength - 2) rect(ctx, PALETTE.trunkLight, x + direction * step, branchY - 2, 1, 2);
      }
    }
  }
  const lean = ((shape >>> 12) % 5) - 2;
  const sway = growth > 0.2 ? breeze(visualTime, (shape % 101) / 17, rainy) : 0;
  const crownX = x + sway;
  const fullLeaves = structure?.fullLeaves ?? [
    ['leavesDark', crownX, leafY + 4, leafWidth, Math.round(leafWidth * 0.67)],
    ['leaves', crownX - Math.round(leafWidth * 0.34), leafY, Math.round(leafWidth * 0.7), Math.round(leafWidth * 0.65)],
    ['leavesLight', crownX + Math.round(leafWidth * 0.22) + lean, leafY - 3, Math.round(leafWidth * 0.72), Math.round(leafWidth * 0.65)],
    ['leavesTop', crownX - Math.round(leafWidth * 0.25) + lean, leafY - Math.round(leafWidth * 0.42), Math.round(leafWidth * 0.55), Math.round(leafWidth * 0.34)],
  ];
  const leaves = fullLeaves.map(([key, cx, cy, rx, ry]) => [key, cx, cy, Math.round(rx * leafScale), Math.round(ry * leafScale)]);
  const leavesReduced = leaves.some((leaf, i) => leaf[3] !== fullLeaves[i][3] || leaf[4] !== fullLeaves[i][4]);
  const leafColor = key => leafScale < 1 ? mixColor(palette[key], '#9c956c', (1 - leafScale) * 0.45) : palette[key];
  const onLeaf = (px, py) => leaves.some(([, cx, cy, rx, ry]) => {
    if (rx <= 0 || ry <= 0) return false;
    const x = px - cx, y = py - cy, matrix = structure?.matrix;
    const dx = matrix ? matrix.d*x - matrix.b*y : x, dy = matrix ? -matrix.c*x + matrix.a*y : y;
    return (dx/rx)**2 + (dy/ry)**2 <= 1;
  });
  const tips = structure?.fruits ?? Array.from({ length: 6 }, (_, i) => {
    const h = hash(i, 7, shape);
    return { x: crownX + Math.round(((h % 100) / 100 - 0.5) * leafWidth * 1.5),
      y: leafY + Math.round((((h >>> 8) % 100) / 100 - 0.5) * leafWidth * 0.9) };
  });
  if (leavesReduced) {
    // 実の有無で枝を生やさない。元の葉塊と六つの実の位置を幹へつなぎ、葉の下から露出させる。
    const branchTips = tips.map(tip => ({ x: tip.x + 2, y: tip.y + 3 }));
    branchTips.push(...leaves.map(([, cx, cy]) => ({ x: cx, y: cy })));
    for (const tip of branchTips) {
      const dx = tip.x - x, dy = tip.y - (leafY + 5);
      const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
      for (let step = 0; step <= steps; step++) {
        rect(ctx, PALETTE.trunk, x + dx * step / steps, leafY + 5 + dy * step / steps);
      }
    }
  }
  // 葉塊は不透明のまま小さくする。半径0はellipseの最小1pxへ丸めず省略する。
  for (const [key, cx, cy, rx, ry] of leaves) if (rx > 0 && ry > 0) {
    if (structure) affineEllipse(ctx, leafColor(key), cx, cy, rx, ry, structure.matrix);
    else ellipse(ctx, leafColor(key), cx, cy, rx, ry);
  }
  // 固定shapeから枝先・葉のまとまりを得る。成長しても配置を再抽選しない。
  for (let i = 0; i < 6; i += 1) {
    const { x: lx, y: ly } = tips[i];
    const leafForm = inherited(tree, 'leafWidth');
    const markWidth = Math.max(1, (growth > 0.55 ? 3 : 2) + Math.round((leafForm - 0.5) * 4));
    const markHeight = leafForm < 0.34 ? 3 : leafForm > 0.66 ? 2 : 1;
    if (i < (3 + vitality * 3) * foliage && ((!leavesReduced && leafForm === 0.5)
      || (onLeaf(lx, ly) && onLeaf(lx + markWidth - 1, ly + markHeight - 1)))) {
      rect(ctx, leafColor(i % 2 ? 'leavesTop' : 'leavesDark'), lx, ly, markWidth, markHeight);
    }
    drawFruit(ctx, lx, ly, finite(tree.fruit) - i);
  }
}

function drawFruit(ctx, lx, ly, portion) {
  if (portion >= 1) {
    rect(ctx, '#985c3e', lx + 1, ly + 2, 3, 3);
    rect(ctx, '#e3a46b', lx + 1, ly + 2, 2, 2);
    rect(ctx, '#f3c68c', lx + 1, ly + 2);
    rect(ctx, '#ffe393', lx + 2, ly + 2);
    rect(ctx, '#ef8243', lx + 2, ly + 3, 2);
    rect(ctx, '#bf5637', lx + 2, ly + 4);
  } else if (portion > 0) {
    const size = portion < 0.25 ? 1 : portion < 0.65 ? 2 : 3;
    const top = ly + 5 - size;
    rect(ctx, '#637b42', lx + 1, top, size, size);
    if (size > 1) rect(ctx, '#bbca85', lx + 1, top, size - 1, size - 1);
    if (size === 3) rect(ctx, '#d4dba2', lx + 1, top, 1, 1);
  }
}

function bushGeometry(bush, tile, foliage = 1) {
  const growth = clamp(finite(bush.growth), 0, 1);
  const vitality = clamp(finite(bush.vitality, 1), 0, 1);
  const unit = tile / 12;
  const width = Math.max(8, Math.round((16 + growth * 28) * unit * (1 + (inherited(bush, 'branchSpread') - 0.5) * 0.30)));
  const height = Math.max(5, Math.round((10 + growth * 18) * unit * (1 + (inherited(bush, 'height') - 0.5) * 0.35)));
  const fullness = (0.45 + vitality * 0.55) * (0.55 + clamp(foliage, 0, 1) * 0.45)
    * clamp(vitality / 0.12, 0.18, 1);
  // 小さい再生株も同じ姿にする。根の蓄えや経過時間から葉を推測しない。
  const shoot = bush.phase === 'sprout' || bush.phase === 'dormant'
    ? clamp((growth - 0.02) / 0.38, 0, 1) : 1;
  return { x: Math.round((bush.x + 0.5) * tile), y: Math.round((bush.y + 0.7) * tile),
    growth, vitality, width, height, fullness, shoot };
}

function bushOverlaps(bush, tile, point, foliage) {
  if (!point || !Number.isFinite(bush.x) || !Number.isFinite(bush.y)) return false;
  const { x, y, width, height } = bushGeometry(bush, tile, foliage);
  return Math.abs(point.x - x) < width / 2 + PIKARIN_SIZE / 2 + 5
    && point.y + 5 > y - height - 3 && point.y - PIKARIN_ANCHOR.y - 4 < y + 3;
}

function plantBounds(object, tile, foliage, shapeForTree) {
  const plant = object.item;
  if (!Number.isFinite(plant.x) || !Number.isFinite(plant.y)) return null;
  let left, right, top, bottom;
  if (object.kind === 'tree') {
    const structure = shapeForTree(plant);
    if (structure) return structure.bounds;
    const g = treeGeometry(plant, tile, foliage);
    const leafY = g.y - g.height + Math.round(g.width * 0.55);
    const halfWidth = Math.max(g.leafWidth * 1.2 + 4, g.width * 0.7 + 1);
    left = g.x - halfWidth; right = g.x + halfWidth;
    top = leafY - g.leafWidth * 1.1 - 4;
    bottom = Math.max(g.y + 1, leafY + g.leafWidth * 0.7 + 4);
  } else {
    const g = bushGeometry(plant, tile, foliage);
    left = g.x - g.width / 2 - 3; right = g.x + g.width / 2 + 3;
    top = g.y - g.height - 3; bottom = g.y + 3;
  }
  return { left, right, top, bottom };
}

function plantOverlapsNest(object, tile, nest, foliage, shapeForTree) {
  const bounds = plantBounds(object, tile, foliage, shapeForTree);
  if (!bounds) return false;
  const { left, right, top, bottom } = bounds, n = nestGeometry(nest, tile);
  if (n.leaves === 0 && n.twigs === 0) return false;
  // 枝・葉片まで含む粗い範囲。実際の透過は寝床の画素だけに限定する。
  return right > n.left && left < n.right && bottom > n.top && top < n.bottom;
}

function plantOverlapsFlower(object, tile, flower, foliage, shapeForTree) {
  const bounds = plantBounds(object, tile, foliage, shapeForTree);
  if (!bounds) return false;
  const x = Math.round((flower.x + 0.5) * tile), y = Math.round((flower.y + 0.7) * tile);
  // 根元の固定ずれ・風・頭部・茎・葉を含む。切り抜きには同時刻の実花画素を使う。
  const open = flower.phase === 'bloom' && flower.progress >= 0.2 && flower.progress < 0.75;
  const leafReach = (tile > 8 ? 7 : 5) + (inherited(flower, 'leafWidth') > 0.66 ? 2 : 0);
  const reach = open && inherited(flower, 'flowerCluster') > 0.66 ? Math.max(leafReach, 6) : leafReach;
  const headY = y - flowerStemHeight(flower, tile);
  return bounds.right > x - reach && bounds.left < x + reach + 1
    && bounds.bottom > headY - 3 && bounds.top < (open ? Math.max(y, headY + 3) : y) + 1;
}

const BUSH_FLOWER_POINTS = [[-0.29, -0.3], [0.13, -0.58], [-0.06, -0.7], [0.3, -0.33],
  [-0.34, -0.5], [0.03, -0.27], [0.28, -0.57]];

const BUSH_PETALS = ['#f1dfb1', '#e7b3bc', '#bfc5e7'].map(tint => ({
  tint, rim: mixColor(tint, '#fffde7', .62), shade: mixColor(tint, '#90466b', .36),
  faded: mixColor(tint, '#ad9d7b', .3),
}));
const BUSH_LOBES = [
  { dx: -0.28, dy: -0.29, rx: 0.22, ry: 0.29, start: 0.2 },
  { dx: 0.25, dy: -0.36, rx: 0.23, ry: 0.36, start: 0.45 },
  { dx: 0, dy: -0.57, rx: 0.28, ry: 0.4, start: 0 },
];

function drawBushFlower(ctx, stage, x, y, { tint, rim, shade, faded }, compact, mirror) {
  if (stage === 'bud') {
    rect(ctx, tint, x, y - 1, 1, 2);
  } else if (stage === 'swollen') {
    rect(ctx, '#425d3f', x, y + 1);
    rect(ctx, tint, x - 1, y - 1, 2, 2);
    rect(ctx, '#fff7dd', x - 1, y - 1);
  } else if (stage === 'green-seed' || stage === 'ripe-seed') {
    const ripe = stage === 'ripe-seed';
    rect(ctx, '#796c50', x, y - 1, 1, 4);
    rect(ctx, '#796c50', x - 1, y, 3, 2);
    rect(ctx, ripe ? '#bba06a' : '#adb579', x - 1, y, 2, 1);
    rect(ctx, ripe ? '#d5c298' : '#ced0a0', x, y - 1);
    if (ripe) rect(ctx, '#655b45', x, y + 1);
  } else if (stage === 'spent') {
    rect(ctx, '#8f805b', x, y, 1, 3);
    rect(ctx, tint, x - 1, y + 1);
    rect(ctx, tint, x + 1, y);
  } else if (stage === 'fading') {
    rect(ctx, faded, x - 1, y - 1, 3, 2);
    rect(ctx, faded, x - (compact ? 1 : 2), y, compact ? 3 : 5, 1);
    rect(ctx, faded, x + mirror, y + 1);
    rect(ctx, '#a48b5e', x, y);
  } else if (stage === 'opening' || compact) {
    rect(ctx, tint, x - 1, y, 3, 1);
    rect(ctx, tint, x, y - 1, 1, 3);
    // 小画面では花の幅を3pxに抑え、上縁と下側の花弁を描き分ける。
    if (stage === 'open') {
      rect(ctx, '#fff7dd', x - 1, y - 1);
      rect(ctx, shade, x + 1, y + 1);
      rect(ctx, tint, x + mirror, y - mirror);
    }
    rect(ctx, '#d38538', x, y);
  } else {
    rect(ctx, tint, x - 2, y - 1, 5, 2);
    rect(ctx, rim, x - 1, y - 2, 2);
    rect(ctx, rim, x - 2, y - 1);
    rect(ctx, tint, x - 1, y + 1, 3);
    rect(ctx, shade, x - 1, y + 2);
    rect(ctx, shade, x + 1, y + 2);
    rect(ctx, '#fff5a6', x, y - 1);
    rect(ctx, '#f7b540', x, y);
    rect(ctx, '#bb6c3e', x, y + 1);
  }
}

function drawBush(ctx, bush, tile, visualTime, rainy, palette, foliage) {
  if (!Number.isFinite(bush.x) || !Number.isFinite(bush.y)) return;
  const { x, y, growth, vitality, width, height, fullness, shoot } = bushGeometry(bush, tile, foliage);
  const shape = finite(bush.shape, hash(bush.x, bush.y, finite(bush.id))) >>> 0;
  const mirror = shape % 2 ? -1 : 1;
  const lean = ((shape >>> 8) % 3 - 1) * Math.max(1, Math.round(tile / 12));
  const sway = growth > 0.2 ? breeze(visualTime, (shape % 79) / 13, rainy) : 0;
  if (shoot <= 0.08) {
    // 地上部をほぼ失った株には、葉塊の最小半径を適用しない。
    rect(ctx, '#7f8265', x - 1, y, 3, 1);
    rect(ctx, '#7f8265', x, y - 1, 1, 2);
    return;
  }
  const branchGrowth = BUSH_LOBES.map(({ start }) => clamp((shoot - start) / (1 - start), 0, 1));
  // 幹のない三本の短い枝。衰弱や冬で葉が減っても、株の向きと枝先を保つ。
  const extent = shoot === 1 ? 1 : fullness + (1 - fullness) * shoot;
  for (let index = 0; index < BUSH_LOBES.length; index++) {
    if (branchGrowth[index] <= 0.08) continue;
    const lobe = BUSH_LOBES[index];
    const dx = Math.round(lobe.dx * width * extent) * mirror, dy = Math.round(lobe.dy * height * extent);
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let step = 0; step <= steps; step++) {
      rect(ctx, '#7f8265', x + Math.round(dx * step / steps), y + Math.round(dy * step / steps));
    }
  }
  // 地上部をほぼ失った休眠株には、再生を待つ低い根元だけを残す。
  if (bush.phase === 'dormant' && growth < 0.25 && vitality < 0.06) return;
  const green = vitality < 1
    ? palette.bushLeaves.map(color => mixColor(color, '#9d967b', (1 - vitality) * .7))
    : palette.bushLeaves;
  const foliageWidth = width * fullness, foliageHeight = height * fullness;
  for (let index = 0; index < BUSH_LOBES.length; index++) {
    const lobe = BUSH_LOBES[index];
    const development = branchGrowth[index];
    if (development <= 0.08) continue;
    const lx = x + Math.round(lobe.dx * foliageWidth) * mirror + (index === 2 ? lean : 0) + sway;
    const ly = y + Math.round(lobe.dy * foliageHeight);
    const rx = Math.round(Math.max(2, Math.round(lobe.rx * foliageWidth * (1 + (inherited(bush, 'leafWidth') - 0.5) * 0.4))) * development);
    const ry = Math.round(Math.max(2, Math.round(lobe.ry * foliageHeight)) * development);
    if (rx < 2 || ry < 2) {
      // 幼い葉は短い枝の両側に付く。葉塊を縮小した丸だけにしない。
      rect(ctx, green[0], lx - 1, ly, 3, 1);
      rect(ctx, green[2], lx - 2, ly - 2, 2, 2);
      rect(ctx, green[2], lx + 1, ly - 2, 2, 2);
      rect(ctx, green[4], lx - 2, ly - 2);
      rect(ctx, green[4], lx + 2, ly - 2);
      continue;
    }
    drawBushLeaves(ctx, { x: lx, y: ly, rx, ry, reverse: index === 1 }, green);
  }
  const phase = bush.phase;
  const petals = BUSH_PETALS[clamp(Math.floor(finite(bush.kind)), 0, 2)];
  const clusterScale = 1 - (inherited(bush, 'flowerCluster') - 0.5) * 0.5;
  for (const [i, stage] of bushFlowerStages(bush).entries()) {
    const [fx, fy] = BUSH_FLOWER_POINTS[i];
    const h = hash(i, 57, shape);
    const hx = x + Math.round(fx * foliageWidth * clusterScale) * mirror + sway;
    const hy = y + Math.round((fy + (fy + 0.5) * (clusterScale - 1)) * foliageHeight) + ((h >>> 4) % 2);
    drawBushFlower(ctx, stage, hx, hy, petals, tile <= 8, mirror);
  }
  if (phase === 'dormant' && shoot > 0.6) {
    for (const direction of [-1, 1]) {
      const sx = x + direction * Math.round(foliageWidth * 0.2);
      rect(ctx, '#9b906c', sx, y - Math.round(foliageHeight * 0.6), 1, Math.max(2, Math.round(tile / 4)));
    }
  } else if (phase === 'sprout' && shoot > 0.85) {
    rect(ctx, green[4], x + lean + sway, y - Math.round(foliageHeight * 0.82), 2, 1);
  }
}

function skyLight(world, season) {
  const hour = ((finite(world.tick) % TICKS_PER_DAY) / TICKS_PER_DAY * 24 + 6) % 24;
  const dayLength = clamp(finite(season.dayLength, 14), 1, 24);
  const sunriseHour = 13 - dayLength / 2, sunsetHour = 13 + dayLength / 2;
  const darkness = hour < sunriseHour ? clamp((sunriseHour - hour) / 2, 0, 1)
    : clamp((hour - (sunsetHour - 2)) / 2, 0, 1);
  const sunset = clamp(1 - Math.abs(hour - (sunsetHour - 2)) / 2.5, 0, 1);
  const sunrise = clamp(1 - Math.abs(hour - (sunriseHour + 0.5)) / 1.5, 0, 1);
  const warmth = (sunset * 0.16 + sunrise * 0.06) * (world.weather === 'sunny' ? 1 : 0.35);
  return { darkness, warmth };
}

function drawAtmosphere(ctx, world, width, height, seed, visualTime, characterPoint, sunlight, { darkness, warmth }, rainCount, figures, glow) {
  const margin = WORLD_MARGIN;
  const atmosphereWidth = width + margin.left + margin.right, atmosphereHeight = height + margin.top + margin.bottom;
  const wash = color => rect(ctx, color, -margin.left, -margin.top, atmosphereWidth, atmosphereHeight);
  const night = darkness * 0.42;
  if (night > 0) wash(`rgba(21,33,102,${night.toFixed(3)})`);
  if (warmth > 0) wash(`rgba(239,172,99,${warmth.toFixed(3)})`);
  if (world.weather === 'cloudy') wash('rgba(78,103,109,0.07)');
  if (world.weather === 'rain') {
    wash('rgba(66,103,112,0.12)');
    for (let i = 0; i < rainCount; i += 1) {
      const h = hash(i, 17, seed);
      const x = (h % width + Math.floor(visualTime / 100)) % width;
      const y = ((h >>> 8) % height + Math.floor(visualTime / 35)) % height;
      rect(ctx, 'rgba(221,237,225,0.6)', x, y, 1, 3);
      rect(ctx, 'rgba(221,237,225,0.4)', x - 1, y + 3, 1, 2);
    }
    // 既存の雨は世界の幅/高さで巡回する。外縁の雨だけ別hashで足し、世界内は触らない。
    const edgeRainCount = Math.round(rainCount * (atmosphereWidth * atmosphereHeight / (width * height) - 1));
    for (let i = 0; i < edgeRainCount; i += 1) {
      const h = hash(i, 83, seed);
      const x = (h % atmosphereWidth + Math.floor(visualTime / 100)) % atmosphereWidth - margin.left;
      const y = ((h >>> 8) % atmosphereHeight + Math.floor(visualTime / 35)) % atmosphereHeight - margin.top;
      for (let dy = 0; dy < 5; dy += 1) {
        const dx = dy < 3 ? x : x - 1, py = y + dy;
        if (dx < 0 || dx >= width || py < 0 || py >= height) {
          rect(ctx, dy < 3 ? 'rgba(221,237,225,0.6)' : 'rgba(221,237,225,0.4)', dx, py);
        }
      }
    }
  }
  for (const figure of figures ?? [{ point: characterPoint, focused: true }]) {
    const actor = world.characters?.find(item => item.id === figure.id);
    const sunbathing = figure.focused && sunlight?.weather === 'sunny';
    const light = finite((actor?.character ?? world.character)?.light);
    if (!figure.point || (!sunbathing && (night <= 0.12 || light <= 20))) continue;
    const { x, y } = figure.point;
    const hue = actor?.traits.hue ?? 0.5;
    // 明るい面にだけ暖色を強く載せ、目と輪郭の暗さを残す。
    if (night > 0 && light > 20) {
      const scale = figure.scale ?? 1;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y - 20 * scale));
      ctx.scale(scale, scale);
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = darkness * clamp((light - 20) / 140, 0, 1);
      rect(ctx, glow, -42, -42, 84, 84);
      ctx.restore();
    }
    // 点滅は装飾のみ。光の回復・消耗は世界側の状態を読む。
    for (let i = 0; i < 3; i += 1) {
      const h = hash(i, 11, seed);
      const phase = (visualTime + h % 4700) % 4700;
      if (phase > 3600) continue;
      const px = x + (i % 2 ? -1 : 1) * (22 + h % 6);
      const py = y - 9 - (h >>> 8) % 19 - Math.floor(phase / 700);
      const tint = hue < 0.4 ? '#ffd079' : hue > 0.6 ? '#f7ffb5' : sunbathing ? '#f6e9ae' : '#e7e4ab';
      rect(ctx, tint, px, py);
      if (sunbathing && phase > 1400 && phase < 2100) {
        rect(ctx, tint, px - 1, py, 3, 1);
        rect(ctx, tint, px, py - 1, 1, 3);
      }
    }
  }
}

function farewell(ctx, world, tile) {
  const history = world.population?.history ?? [];
  for (let index = history.length - 1; index >= 0; index--) {
    const entry = history[index], elapsed = world.tick - entry.deathTick;
    if (elapsed > 24) break;
    ctx.save();
    ctx.globalAlpha = 1 - elapsed / 24;
    const x = Math.round((entry.x + 0.5) * tile), y = Math.round((entry.y + 0.8) * tile);
    for (let i = 0; i < 11; i++) {
      const h = hash(entry.id, i, 1234);
      const px = x + Math.round(Math.sin(i * 2.4) * (elapsed * 0.5 + h % 8));
      const py = y - Math.round(elapsed * 1.3) - ((h >>> 10) % 15);
      rect(ctx, '#ffe887', px - 1, py, 3, 1);
      rect(ctx, '#fffcef', px, py - 1, 1, 3);
    }
    ctx.restore();
  }
}

// どの子にも同じ作業姿勢・表情・手元を使い、足元を固定して体を縮小する。
function actorDrawing(world, figure, scene, trees, bushes, time) {
  const { tile, offsetX, offsetY } = scene;
  const { pose, scale, point: characterPoint } = figure;
  const character = world.character;
  const social = world.social;
  const response = social?.response;
  const action = pose?.moving ? (character.carrying ? 'carry' : 'walk') : character?.action;
  const shelter = pose?.moving ? null : shelterPose(world);
  const sunlight = pose?.moving ? null : sunbathPose(world);
  const meal = pose?.moving ? null : mealPose(world);
  const sharing = pose?.moving ? null : lightSharingPose(world);
  // 実際に到着した水平3セルの伐採だけ、幹までの画面距離を道具へ渡す。
  // 旧保存の隣接作業・歩行補間・失効した対象は従来の斧を保つ。
  const cutTarget = character?.cutTarget;
  const cutting = world.simulationVersion >= 24 && !pose?.moving && action === 'chop'
    && character.intent === 'chop' && !character.carrying
    && Array.isArray(character.path) && character.path.length === 0
    && character.target?.x === character.x && character.target?.y === character.y
    && cutTarget?.y === character.y && Math.abs(cutTarget.x - character.x) === 3
    && character.facing === (cutTarget.x > character.x ? 'right' : 'left')
    && trees.some(tree => tree.id === cutTarget.id && tree.x === cutTarget.x && tree.y === cutTarget.y);
  const gatheringPlant = world.simulationVersion >= 39 && !pose?.moving && action === 'gather'
    && character.intent === 'gather' && !character.carrying && character.materialKind === 'leaf'
    && character.path?.length === 0 && character.gatherTarget
    && ['tree', 'bush'].includes(character.gatherSource)
    && Math.abs(character.x - character.gatherTarget.x) + Math.abs(character.y - character.gatherTarget.y) === 1
    && (character.gatherSource === 'tree' ? trees : bushes).some(plant => plant.id === character.gatherTarget.id
      && plant.x === character.gatherTarget.x && plant.y === character.gatherTarget.y);
  const greeting = (response || world.treasures?.viewing) && !pose?.moving && !sharing && !meal && !cutting && !gatheringPlant
    && !character.carrying && !['sleep', 'nestWork', 'build'].includes(action);
  const gesture = world.personality?.gesture;
  const watching = figure.parentFacing && !greeting && action === 'explore' && !character.carrying
    && !social?.task && !social?.fruit && !social?.seed && !gesture;
  const characterOptions = {
    hue: figure.hue,
    facing: greeting ? 'front' : pose?.moving ? pose.facing ?? character.facing :
      watching ? figure.parentFacing : figure.partnerFacing ?? sharing?.facing ?? shelter?.facing ?? meal?.facing ?? character.facing,
    action: sharing || shelter?.kind === 'look' ? 'inspect' : shelter?.kind === 'shake' ? 'shake' : action === 'relocate' ? 'build' : action,
    moving: pose?.moving, carrying: social?.fruit ? 'fruit' : character.carrying, actionTicks: character.actionTicks,
    interaction: response?.kind, responseTicks: response ? response.until - world.tick : 0,
    emotion: watching ? 'gaze' : figure.partnerFacing ? 'joy' : emotion(world), habit: gesture?.kind, doubleHabit: gesture?.double,
    flowerColor: world.personality?.flowerVisits?.at(-1)?.color,
    flowerGlow: !figure.partnerFacing && world.personality?.flowerGlow, reunion: currentVisit(world)?.visits > 1,
    habitTicks: gesture ? world.tick - gesture.tick : 0,
    habitLight: gesture ? character.light : 0,
    socialTask: social?.task?.kind, seed: Boolean(social?.seed),
    travellingSeed: Boolean((world.actor ?? world.characters?.[0])?.travellingSeed),
    decoration: social?.packed ? social.decoration : null,
    nestTask: character.nestTask,
    gatheringPlant: Boolean(gatheringPlant),
    materialKind: action === 'relocate' ? null : character.materialKind, inspectKind: sharing ? 'flower' : shelter?.subject ?? character.inspectKind,
    wetness: character.wetness, visualTime: time, sunbath: sunlight,
    cutReach: cutting ? Math.abs(cutTarget.x - character.x) * tile : undefined,
  };
  // 本画面と局所合成用の座標を分け、手元や水滴も描画先の端に合わせる。
  const drawCharacter = (context, dx = offsetX, dy = offsetY) => {
    const x = characterPoint.x + dx, y = characterPoint.y + dy;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (scale !== 1) {
      context.translate(x, y);
      context.scale(scale, scale);
      context.translate(-x, -y);
    }
    drawPikarin(context, x, y, characterOptions);
    if (world.treasures) drawHeldTreasure(context, world, x, y, characterOptions.facing);
    context.restore();
  };
  return { drawCharacter, action, sharing, sunlight, actionTicks: character.actionTicks };
}

/** CanvasのCSS整数倍はUIが担当する。内部解像度は世界計算と独立。 */
export function createRenderer(canvas, { compact = false } = {}) {
  if (!canvas?.getContext) throw new TypeError('描画先のCanvasが必要です。');
  // 表示・写真・透過マスクの転送で描画方式が切り替わると影や雨の丸めが変わる。
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2Dを利用できません。');
  // 画面の基準寸法と世界Canvasを分離し、広い庭でもドットを縮めない。
  const { viewWidth, viewHeight } = gardenSceneLayout(null, { compact });
  let pixelWidth = viewWidth + WORLD_MARGIN.left + WORLD_MARGIN.right, pixelHeight = viewHeight + WORLD_MARGIN.top + WORLD_MARGIN.bottom;
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  ctx.imageSmoothingEnabled = false;
  if (canvas.style) canvas.style.imageRendering = 'pixelated';
  const glow = ctx.createRadialGradient(0, 0, 9, 0, 0, 42);
  glow.addColorStop(0, '#fff79c');
  glow.addColorStop(1, 'rgba(255,208,111,0)');
  let wetPattern = null, wetPatternKey = '';
  let characterLayer, objectLayer;

  function prepareLayer(layer, width, height) {
    const buffer = layer?.canvas ?? canvas.ownerDocument.createElement('canvas');
    // 細かな揺れや1歩ごとに確保し直さず、必要な方向にだけ16px単位で広げる。
    if (!layer || buffer.width < width) buffer.width = Math.ceil(width / 16) * 16;
    if (!layer || buffer.height < height) buffer.height = Math.ceil(height / 16) * 16;
    // マスクは描いた直後に毎回ほかのCanvasから読み取る。
    const context = layer?.ctx ?? buffer.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingEnabled = false;
    return layer ?? { canvas: buffer, ctx: context };
  }

  function render(source, visualTime = 0, pose = null, { visibleBounds = null, layout } = {}) {
    const scene = layout ?? gardenSceneLayout(source, { compact, pose });
    const focus = scene.figures?.find(figure => figure.focused);
    const world = focus && source.characters.length > 1
      ? actorView(source, source.characters.find(actor => actor.id === focus.id)) : source;
    const { width, height, tile, worldWidth, worldHeight, offsetX, offsetY,
      pixelWidth: paddedWidth, pixelHeight: paddedHeight } = scene;
    if (world && Array.isArray(world.tiles) && (pixelWidth !== paddedWidth || pixelHeight !== paddedHeight)) {
      pixelWidth = paddedWidth; pixelHeight = paddedHeight;
      canvas.width = pixelWidth; canvas.height = pixelHeight;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    rect(ctx, PALETTE.grass[0], 0, 0, pixelWidth, pixelHeight);
    if (!world || !Array.isArray(world.tiles)) return;
    const seed = seedNumber(world.config?.seed);
    const time = Math.max(0, finite(visualTime));
    const season = seasonInfo({ tick: Math.max(0, finite(world.tick)), config: world.config ?? {} });
    const light = skyLight(world, season);
    const palette = seasonalPalette(season);
    // 日が沈むにつれて草地だけ先に陰らせ、ぴかりんの近くでも蛍の芯を読み取れるようにする。
    if (light.darkness > 0) {
      for (const colors of [palette.grass, palette.shaded, palette.dry]) {
        for (let i = 0; i < colors.length; i++) colors[i] = groundTint(colors[i], 0x235470, light.darkness * .16);
      }
    }
    const foliage = clamp(finite(season.foliage, 1), 0, 1);
    const patternKey = `${width}:${height}:${tile}:${seed}`;
    if (wetPatternKey !== patternKey) {
      wetPattern = createWetPattern(width, height, tile, seed);
      wetPatternKey = patternKey;
    }
    let waterChanged = false;
    for (let index = 0; index < width * height; index += 1) {
      const cell = world.tiles[index];
      const puddle = cell?.terrain === 'land' ? clamp(finite(cell.puddle), 0, 1) : 0;
      // 核の閾値は元のNumberを読むため、Float32の丸めで小さな変化を隠さない。
      if (puddle !== wetPattern.puddles[index]) waterChanged = true;
      wetPattern.puddles[index] = puddle;
      wetPattern.wetness[index] = puddle;
    }
    if (waterChanged) wetPattern.dirty.fill(1);
    // 草などのセル外への張出しを含め、端数の可視範囲を1セル広く描く。
    // wetness/dirtyと隣接セルの参照は範囲にかかわらず全worldを使う。
    const validBounds = visibleBounds && ['left', 'top', 'right', 'bottom']
      .every(key => Number.isFinite(visibleBounds[key]))
      && visibleBounds.right > visibleBounds.left && visibleBounds.bottom > visibleBounds.top;
    const visibleRange = validBounds ? {
      firstX: Math.floor((visibleBounds.left - offsetX) / tile) - 1,
      lastX: Math.ceil((visibleBounds.right - offsetX) / tile) + 1,
      firstY: Math.floor((visibleBounds.top - offsetY) / tile) - 1,
      lastY: Math.ceil((visibleBounds.bottom - offsetY) / tile) + 1,
    } : null;
    // 全地物は世界座標のまま共通offsetで描き、独立した本体の押し戻しはしない。
    ctx.save();
    ctx.translate(offsetX, offsetY);
    drawOuterGround(ctx, world, tile, width, height, seed, time, palette, visibleRange);
    drawGround(ctx, world, tile, width, height, seed, time, palette, wetPattern, visibleRange);

    const trees = Array.isArray(world.trees) ? world.trees.filter(Boolean) : [];
    const bushes = Array.isArray(world.bushes) ? world.bushes.filter(Boolean) : [];
    const paintTreeShape = treeShapesForFrame(scene, foliage, time, world.weather === 'rain', world.simulationVersion >= 39);
    // 粗い遮蔽範囲は従来の時刻0/雨なしを保つ。揺れる葉の形と混ぜない。
    const overlapTreeShape = time === 0 && world.weather !== 'rain' ? paintTreeShape
      : treeShapesForFrame(scene, foliage, 0, false, world.simulationVersion >= 39);
    for (const tree of trees) {
      if (!Number.isFinite(tree.x) || !Number.isFinite(tree.y)) continue;
      const structure = paintTreeShape(tree);
      if (structure) { drawStructuredTreeShadow(ctx, structure); continue; }
      const geometry = treeGeometry(tree, tile, foliage);
      const shadowWidth = Math.round(geometry.leafWidth * geometry.leafScale);
      if (shadowWidth > 0) shadow(ctx, geometry.x + 3, geometry.y + 1, shadowWidth,
        Math.max(1, Math.round(Math.max(2, Math.round(geometry.leafWidth * 0.3)) * geometry.leafScale)));
    }
    for (const bush of bushes) {
      if (!Number.isFinite(bush.x) || !Number.isFinite(bush.y)) continue;
      const geometry = bushGeometry(bush, tile, foliage);
      const shadowWidth = Math.round(geometry.width * geometry.fullness * 0.44);
      const shadowHeight = Math.max(2, Math.round(tile / 4));
      shadow(ctx, geometry.x, geometry.y + 1,
        geometry.shoot === 1 ? shadowWidth : Math.max(1, Math.round(shadowWidth * (0.25 + geometry.shoot * 0.75))),
        geometry.shoot === 1 ? shadowHeight : Math.max(1, Math.round(shadowHeight * (0.5 + geometry.shoot * 0.5))));
    }
    for (const nest of Array.isArray(world.abandonedNests) ? world.abandonedNests.filter(Boolean) : []) {
      const cell = world.tiles[Math.floor(nest.y) * width + Math.floor(nest.x)];
      const colors = cell?.moisture < 0.25 ? palette.dry : cell?.shade > 0.35 && cell?.moisture > 0.45 ? palette.shaded : palette.grass;
      drawAbandonedNest(ctx, nest, tile, grassGroundColor(colors[groundPatch(nest.x, nest.y, seed)],
        cell?.grass, cell?.shade > 0.35 && cell?.moisture > 0.45));
    }
    // 地表の低い跡として描き、同根の新芽・生木・主役はその上へ重ねる。
    for (const wood of Array.isArray(world.deadwood) ? world.deadwood.filter(Boolean) : []) {
      const cell = world.tiles[wood.y * width + wood.x];
      if (cell?.terrain !== 'land') continue;
      const colors = cell.moisture < 0.25 ? palette.dry : cell.shade > 0.35 && cell.moisture > 0.45 ? palette.shaded : palette.grass;
      drawDeadwood(ctx, wood, world, tile, grassGroundColor(colors[groundPatch(wood.x, wood.y, seed)],
        cell.grass, cell.shade > 0.35 && cell.moisture > 0.45));
    }
    const flowers = Array.isArray(world.flowers) ? world.flowers : [];
    const seedlings = Array.isArray(world.seeds) ? world.seeds : [];
    for (const flower of flowers) drawFlower(ctx, flower, tile, time, world.weather === 'rain');
    for (const seedling of seedlings) drawSeedling(ctx, seedling, tile);
    if (world.simulationVersion >= 40) {
      for (const cache of world.foodCaches ?? []) drawFoodCache(ctx, cache, tile);
      for (const seed of world.flowerSeeds ?? []) if (seed.flight === 0) drawWindSeed(ctx, seed, tile, time);
    }

    const { character, social } = world;
    const decoration = social?.packed ? null : social?.decoration;
    const position = focus?.position ?? pose ?? character;
    const characterPoint = scene.characterPoint;
    const pair = scene.sharedFlower && sharedFlowerLayout(scene, focus, scene.sharedFlower);
    const witness = !pair && watchingFamilyHabit(world, world.actor);
    const parent = witness && scene.figures.find(f => f.id === witness.parent.id);
    const drawing = figure => {
      const actor = source.characters?.find(item => item.id === figure.id);
      const view = figure.focused ? world : actorView(source, actor);
      const partnerFacing = figure === pair?.left ? 'right' : figure === pair?.right ? 'left' : null;
      const parentFacing = parent && actor === witness.child && parent.point.x !== figure.point.x
        ? (parent.point.x > figure.point.x ? 'right' : 'left') : null;
      return actorDrawing(view, { ...figure, hue: actor?.traits.hue, partnerFacing, parentFacing }, scene, trees, bushes, time);
    };
    const { drawCharacter, action, sunlight, sharing } = characterPoint
      ? drawing(focus ?? { pose, point: characterPoint, scale: 1, focused: true }) : {};
    if (characterPoint) shadow(ctx, characterPoint.x, characterPoint.y - 1, Math.round(15 * (focus?.scale ?? 1)), 3);

    const nest = world.nests?.length !== 0 && world.nest && Number.isFinite(world.nest.x) && Number.isFinite(world.nest.y) ? world.nest : null;
    // 本描画と遮蔽マスクで同じ色・形を使い、1描画中に配色を作り直さない。
    const beddingCell = nest ? world.tiles[Math.floor(nest.y) * width + Math.floor(nest.x)] : null;
    const beddingColors = nestColors(world.simulationVersion >= 40 ? surfaceWater(beddingCell) : beddingCell?.puddle ?? 0);
    const drawBedding = context => {
      drawNest(context, nest, tile, beddingColors, decoration);
      if (world.treasures?.items.length) drawTreasureShelf(context, world, tile);
    };
    const watchingNest = nest && !pose?.moving && character?.action === 'inspect'
      && character.intent === 'inspect' && character.inspectKind === 'nest'
      && Array.isArray(character.path) && character.path.length === 0
      && character.target?.x === character.x && character.target?.y === character.y
      && isNestViewingPoint(nest, character);
    // 行動名が切り替わっても近くにいる間は保ち、離れる一歩で徐々に戻す。
    const nestVisibility = nest && characterPoint
      ? watchingNest ? 1 : clamp(3 - Math.abs(position.x - nest.x) - Math.abs(position.y - nest.y), 0, 1) : 0;
    const objects = [];
    const hasRoof = nest && furnishingsOf(nest).roof > 0;
    const flower = characterPoint ? sharing?.flower ?? observedFlower(world, pose) : null;
    // 描画用の項目に遮蔽の有無を持たせる。対象ごとに植物の集合を複製しない。
    let characterCovers = 0, nestCovers = 0, flowerCovers = 0;
    function addPlant(kind, item) {
      const object = { kind, y: finite(item.y) + 0.7, item, index: objects.length, obscures: false };
      const overlaps = kind === 'tree' ? treeOverlaps : bushOverlaps;
      if (characterPoint && object.y >= position.y + 0.8 && overlaps(item, tile, characterPoint, foliage, overlapTreeShape)) {
        characterCovers++;
        object.obscures = true;
      }
      if (nestVisibility > 0 && object.y >= nest.y + (hasRoof ? -1.3 : 0.7)
        && plantOverlapsNest(object, tile, nest, foliage, overlapTreeShape)) {
        nestCovers++;
        object.obscures = true;
      }
      if (flower && plantOverlapsFlower(object, tile, flower, foliage, overlapTreeShape)) {
        flowerCovers++;
        object.obscures = true;
      }
      objects.push(object);
    }
    for (const tree of trees) addPlant('tree', tree);
    for (const bush of bushes) addPlant('bush', bush);
    const hasCovers = characterCovers + nestCovers + flowerCovers > 0;
    const figures = scene.figures ?? [];
    const foreground = [scene.characterBounds];
    for (let order = figures.length - 1; order >= 0; order--) {
      const figure = figures[order];
      if (figure.focused) continue;
      shadow(ctx, figure.point.x, figure.point.y - 1, Math.round(15 * figure.scale), 3);
      // 主役から重なりをたどり、連なった子も一緒に奥へ回す。
      // 同じ深度ではタップ判定と共通の足元順で描き、仲間同士の前後を逆転させない。
      const a = figure.bounds;
      let y = figure.position.y + 0.8;
      if (y > position.y + 0.79 && foreground.some(b => a.left < b.left + b.width
        && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height)) {
        y = position.y + 0.79;
        foreground.push(a);
      }
      const companion = drawing(figure);
      objects.push({ kind: 'companion', y, index: order, draw: companion.drawCharacter });
      if (companion.sharing) {
        const { sharing } = companion;
        objects.push({ kind: 'companion', y: sharing.flower.y + 0.7, index: -3,
          draw: context => drawSharedLight(context, sharing, figure.point, tile, companion.actionTicks, time) });
      }
    }
    for (const other of world.nests?.length > 1 ? world.nests : []) {
      if (other.id === nest?.id) continue;
      const group = world.groups.find(item => item.nestId === other.id);
      const owner = source.characters.find(actor => actor.groupId === group?.id);
      const cell = world.tiles[other.y * width + other.x];
      const colors = nestColors(surfaceWater(cell));
      objects.push({ kind: 'otherNest', y: other.y + 0.7, index: -2, draw: context => {
        drawNest(context, other, tile, colors, owner?.social.packed ? null : owner?.social.decoration);
        if (owner) drawTreasureShelf(context, actorView(source, owner), tile);
      } });
      if (furnishingsOf(other).roof > 0) {
        objects.push({ kind: 'otherNest', y: other.y - 1.3, index: -2,
          draw: context => drawNestRoof(context, other, nestGeometry(other, tile), colors) });
      }
    }
    for (const item of world.ornaments ?? []) {
      const viewing = social?.task?.kind === 'ornament' && social.task.site.x === item.x
        && social.task.site.y === item.y && !character.path.length;
      objects.push({ kind: 'ornament', item, y: viewing ? height + 1 : item.y + 0.7, index: -1 });
    }
    if (nest) objects.push({ kind: 'nest', y: nest.y + 0.7, index: -2 });
    // 北1セルで働く本体より奥へ置き、正面を開けた屋根の下で顔と手仕事を読めるようにする。
    if (hasRoof) objects.push({ kind: 'roof', y: nest.y - 1.3, index: -2 });
    if (characterPoint) objects.push({ kind: 'character', y: position.y + 0.8, index: -1 });
    if (world.simulationVersion >= 40) for (const butterfly of world.butterflies ?? []) {
      objects.push({ kind: 'butterfly', y: butterfly.y + 0.6, index: butterfly.id, item: butterfly });
    }
    if (world.simulationVersion >= 42) for (const firefly of world.fireflies ?? []) {
      objects.push({ kind: 'firefly', y: firefly.y + 0.6, index: firefly.id, item: firefly });
    }
    if (world.simulationVersion >= 40) for (const seed of world.flowerSeeds ?? []) if (seed.flight > 0) {
      objects.push({ kind: 'windSeed', y: seed.y + 0.6, index: seed.id, item: seed });
    }
    if (sharing && characterPoint) objects.push({ kind: 'sharedLight', y: sharing.flower.y + 0.7, index: -3 });
    objects.sort((a, b) => a.y - b.y || a.index - b.index);
    const nearFlower = item => item && Math.abs(item.x - flower.x) <= 1 && Math.abs(item.y - flower.y) <= 1;
    const laterFlowers = flowerCovers && flowers.slice(flowers.indexOf(flower) + 1).filter(nearFlower);
    const flowerSeedlings = flowerCovers && seedlings.filter(nearFlower);
    // 寝床の材料量で主役の透過率が変わらないよう、遮蔽数は対象ごとに数える。
    const characterErase = Math.pow(0.68, 1 / Math.max(1, characterCovers));
    const nestErase = Math.pow(0.68, 1 / Math.max(1, nestCovers));
    const flowerErase = Math.pow(0.82, 1 / Math.max(1, flowerCovers));
    const drawObject = (context, object) => (object.kind === 'tree' ? drawTree : drawBush)(context,
      object.item, tile, time, world.weather === 'rain', palette, foliage, paintTreeShape);
    // 主役と道具の周囲から始め、重なる株を丸ごと描ける範囲まで広げる。
    // 透過に使わない地図の余白や遠くの木は合成用Canvasに含めない。
    let layerX, layerY, layerWidth, layerHeight;
    if (hasCovers) {
      layerX = characterPoint.x - 52;
      layerY = characterPoint.y - 68;
      let right = characterPoint.x + 52, bottom = characterPoint.y + 20;
      for (const object of objects) {
        if (!object.obscures) continue;
        const bounds = plantBounds(object, tile, foliage, paintTreeShape);
        layerX = Math.min(layerX, Math.floor(bounds.left) - 8);
        layerY = Math.min(layerY, Math.floor(bounds.top) - 8);
        right = Math.max(right, Math.ceil(bounds.right) + 8);
        bottom = Math.max(bottom, Math.ceil(bounds.bottom) + 8);
      }
      characterLayer = prepareLayer(characterLayer, right - layerX, bottom - layerY);
      objectLayer = prepareLayer(objectLayer, right - layerX, bottom - layerY);
      layerWidth = characterLayer.canvas.width;
      layerHeight = characterLayer.canvas.height;
      // 地図端では水滴の押し戻し位置を本画面と一致させる。
      layerX = clamp(layerX, -offsetX, pixelWidth - layerWidth - offsetX);
      layerY = clamp(layerY, -offsetY, pixelHeight - layerHeight - offsetY);
      characterLayer.ctx.setTransform(1, 0, 0, 1, -layerX, -layerY);
      objectLayer.ctx.setTransform(1, 0, 0, 1, -layerX, -layerY);
      characterLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
    }
    let nestDrawn = false, roofDrawn = false, characterDrawn = false;
    const addNestMask = ({ roof = roofDrawn, bedding = nestDrawn } = {}) => {
      if (!hasCovers || nestVisibility === 0) return;
      const mask = characterLayer.ctx;
      // 片を半透明で重ねず、寝床全体を一度描いてから均一な強度で合成する。
      objectLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
      if (roof) drawNestRoof(objectLayer.ctx, nest, nestGeometry(nest, tile), beddingColors);
      if (bedding) drawBedding(objectLayer.ctx);
      mask.save();
      mask.globalCompositeOperation = 'destination-over';
      mask.globalAlpha = nestVisibility * nestErase;
      mask.drawImage(objectLayer.canvas, layerX, layerY);
      mask.restore();
    };
    const addFlowerMask = () => {
      if (!flowerCovers) return;
      const mask = characterLayer.ctx, ink = objectLayer.ctx;
      ink.clearRect(layerX, layerY, layerWidth, layerHeight);
      drawFlower(ink, flower, tile, time, world.weather === 'rain');
      // すでに手前へ描いた主役・寝床の透過率を花マスクで強めない。
      ink.save();
      ink.globalCompositeOperation = 'destination-out';
      // 花の後に描かれた別株や種の画素を、観察対象として透かさない。
      for (const other of laterFlowers) drawFlower(ink, other, tile, time, world.weather === 'rain');
      for (const seedling of flowerSeedlings) drawSeedling(ink, seedling, tile);
      if (characterDrawn) drawCharacter(ink, -layerX, -layerY);
      if (roofDrawn) drawNestRoof(ink, nest, nestGeometry(nest, tile), beddingColors);
      if (nestDrawn) drawBedding(ink);
      ink.restore();
      mask.save();
      mask.globalCompositeOperation = 'destination-over';
      mask.globalAlpha = flowerErase;
      mask.drawImage(objectLayer.canvas, layerX, layerY);
      mask.restore();
    };
    const attenuateCharacterMask = () => {
      const mask = characterLayer.ctx;
      mask.save();
      mask.globalCompositeOperation = 'destination-in';
      mask.globalAlpha = characterErase;
      rect(mask, '#000000', layerX, layerY, layerWidth, layerHeight);
      mask.restore();
    };
    addFlowerMask();
    // 木と茂みを合わせたn個でも本体と近くの寝床の寄与を最低68%残す。
    for (const object of objects) {
      if (object.draw) {
        object.draw(ctx);
      } else if (object.kind === 'ornament') {
        drawOrnament(ctx, object.item, tile, time);
      } else if (object.kind === 'windSeed') {
        drawWindSeed(ctx, object.item, tile, time);
      } else if (object.kind === 'butterfly') {
        drawButterfly(ctx, object.item, world, tile, time);
      } else if (object.kind === 'firefly') {
        drawFirefly(ctx, object.item, world, tile);
      } else if (object.kind === 'sharedLight') {
        drawSharedLight(ctx, sharing, characterPoint, tile, character.actionTicks, time);
      } else if (object.kind === 'roof') {
        drawNestRoof(ctx, nest, nestGeometry(nest, tile), beddingColors);
        roofDrawn = true;
        if (flowerCovers) {
          characterLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
          if (characterDrawn) {
            drawCharacter(characterLayer.ctx, -layerX, -layerY);
            attenuateCharacterMask();
          }
        }
        addNestMask({ roof: true, bedding: false });
        addFlowerMask();
      } else if (object.kind === 'nest') {
        drawBedding(ctx);
        nestDrawn = true;
        if (flowerCovers || (roofDrawn && hasCovers)) {
          // 屋根と敷面を一度のマスクへ組み直し、重なる支柱で濃度を二重に蓄積しない。
          // 寝床の下にあった花マスクも除き、描画済みの対象だけで組み直す。
          characterLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
          if (characterDrawn) {
            drawCharacter(characterLayer.ctx, -layerX, -layerY);
            attenuateCharacterMask();
          }
        }
        addNestMask();
        addFlowerMask();
      } else if (object.kind !== 'character') {
        if (object.obscures) {
          const layer = objectLayer.ctx;
          layer.clearRect(layerX, layerY, layerWidth, layerHeight);
          drawObject(layer, object);
          layer.save();
          layer.globalCompositeOperation = 'destination-out';
          layer.drawImage(characterLayer.canvas, layerX, layerY);
          layer.restore();
          ctx.drawImage(objectLayer.canvas, layerX, layerY);
        } else drawObject(ctx, object);
      } else if (characterCovers || nestCovers) {
        // この層はマスクも兼ねる。寝床を主役の深度で二重描画しない。
        characterLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
        drawCharacter(characterLayer.ctx, -layerX, -layerY);
        ctx.drawImage(characterLayer.canvas, layerX, layerY);
        attenuateCharacterMask();
        characterDrawn = true;
        if (nestDrawn || roofDrawn) addNestMask();
        addFlowerMask();
      } else {
        drawCharacter(ctx);
        characterDrawn = true;
        if (flowerCovers) {
          characterLayer.ctx.clearRect(layerX, layerY, layerWidth, layerHeight);
          if (nestDrawn || roofDrawn) addNestMask();
          addFlowerMask();
        }
      }
    }
    drawBird(ctx, world, tile, time, paintTreeShape);
    drawAtmosphere(ctx, world, worldWidth, worldHeight, seed, time, characterPoint, sunlight, light,
      Math.round(36 * width * height / (32 * 24)), scene.figures, glow);
    farewell(ctx, world, tile);
    ctx.restore();
    if (pair) drawSharedFlower(ctx, pair, scene.figures, validBounds ? visibleBounds : null, time);
    if (witness) drawFamilyHearts(ctx, witness, figures, validBounds ? visibleBounds : null, time);
    const dream = characterPoint && action === 'sleep' && currentDream(world);
    const paired = dream && scene.dreamNeighborId && drawPairedDream(ctx, world, scene, time, visibleBounds);
    if (dream && !paired) drawDream(ctx, dream, characterPoint.x + offsetX,
      characterPoint.y + offsetY + Math.round(40 * (1 - (focus?.scale ?? 1))), time, visibleBounds,
      world.personality.flowerDreamColor);
    for (const layer of [characterLayer, objectLayer]) if (layer) layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { worldBounds: scene.worldBounds, characterBounds: scene.characterBounds };

  }

  return Object.freeze({ render, viewWidth, viewHeight,
    get width() { return pixelWidth; }, get height() { return pixelHeight; } });
}
