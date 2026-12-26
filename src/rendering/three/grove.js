import { Color } from '../../vendor/three.module.js';
import { mixColor } from '../../core/color.js';
import { branchSegments } from '../../simulation/tree-structure.js';
import { traitValue } from '../../simulation/heritage.js';
import { daylight, dayInfo, seasonInfo } from '../../simulation/time.js';
import { petalOpening } from '../../simulation/petals.js';
import { blossomName, flowerLayout, petalCount } from '../wildflowers.js';
import { seasonBlend } from '../seasons.js';
import { orchardBloom } from '../orchard-bloom.js';
import { crownSpread, treeAppearance } from '../tree-appearance.js';
import { bushFlowerStages } from '../bush-flowers.js';
import { createPlantParts, fraction, offset, point, radial, tau, treeScale, trunkLift } from './botany.js';
import { blocksGuest, crossesFrame, crossesLanterns, drawHomes, drawLanterns, lanternsBlockFace } from './homes.js';
import { drawHearth } from './campfire.js';

const shrubFoliage = [
  ['#5b7936', '#779442', '#94ac46', '#476633', '#678637'],
  ['#346030', '#528332', '#7ba939', '#27533c', '#396e2e'],
  ['#ad5724', '#d58318', '#ebad22', '#90452a', '#be5021'],
  ['#746947', '#857343', '#bca15b', '#584e36', '#7c6e3b'],
];
const deadBark = new Color('#876847');
const snowTint = new Color('#e5edf0');
const shrubStem = new Color('#6a6131');
const rootAt = item => point(item.x + .5, 0, item.y + .5);
const FLOWER_SCALE = .75;

// 枝の東・南・高さをワールド座標に直す。小鳥がとまる足場も同じ座標を使う。
function treePoints(tree, branches) {
  const scale = treeScale(tree), lift = trunkLift(tree);
  return branches.map(({ to }) => offset(rootAt(tree), to.x * scale, to.z * scale * 1.14 + lift, to.y * scale));
}

export function branchTips(tree) {
  return treePoints(tree, branchSegments(tree));
}

// 寝床の両端や日光浴の仲間は、画面の中心から離れていても顔が見える。
function watchedHeads(camera, nearby, subject) {
  const heads = [];
  const basking = subject?.actor?.character.action === 'sunbathe';
  for (const r of nearby) {
    const { x, z, size, actor } = r;
    const action = actor?.character.action;
    const asleep = action === 'sleep' && !r.figure.pose?.moving;
    if (r !== subject && !asleep && !(basking && action === 'sunbathe')) continue;
    const head = point(x, size * (asleep ? .32 : .55), z).applyMatrix4(camera.matrixWorldInverse);
    if (head.z >= 0) continue;
    const screen = head.clone().applyMatrix4(camera.projectionMatrix);
    if (Math.abs(screen.x) <= 1 && Math.abs(screen.y) <= 1) heads.push({ x, z, size, head });
  }
  return heads;
}

// カメラ座標で枝先の深さに顔を投影し、その位置で二つの半径を比べる。
function coversHead(camera, tree, scale, { x, z, size, head }) {
  if (Math.hypot(tree.x + .5 - x, tree.y + .5 - z) > 3 * scale + size) return false;
  const radius = Math.max(.88, crownSpread(tree)) * scale;
  return branchTips(tree).some(tip => {
    tip.applyMatrix4(camera.matrixWorldInverse);
    if (tip.z <= head.z || tip.z >= 0) return false;
    const depth = tip.z / head.z;
    const gap = Math.hypot(tip.x - head.x * depth, tip.y - head.y * depth);
    return gap < .46 * size * depth + radius;
  });
}

export function flowerTip(flower) {
  const { x, y, h } = flowerLayout(flower);
  const height = (.45 + .32 * traitValue(flower, 'height'))
    * (flower.phase === 'sprout' ? .25 + flower.progress * .55 : flower.phase === 'dormant' ? .05 : 1);
  return point(x + .09 * FLOWER_SCALE * Math.cos(h), height * FLOWER_SCALE, y + .085 * FLOWER_SCALE * Math.sin(h));
}

function flowerRadius(item) {
  if (item.phase === 'seed') return .068 * FLOWER_SCALE;
  if (item.phase !== 'bloom' && item.phase !== 'bud') return 0;
  const size = (.186 + item.vitality * .102) * FLOWER_SCALE;
  return item.phase === 'bud' ? size * (.6 + .29 * item.progress) : size;
}

function fruit(parts, p, radius, color) {
  const angle = 2.4 * Math.sin(p.x + p.z);
  const stem = radial(p, angle, .046, radius * 1.73);
  parts.oval(p, color, radius, radius * .999, radius, 'berry');
  parts.rod(offset(p, 0, .78 * radius, 0), stem, .012, '#76583c');
  parts.leaf(stem, angle, -.13, radius * 1.65, radius * .96, '#80a547');
  return stem;
}

// 小枝を取り巻くように葉を開く。遠景や落葉時にも先と途中の両方に葉を残す。
function spray(parts, crown, extent, { joint, end, yaw, level, seed, bearing }) {
  const { form, palette, leaves, detail, snow, dew } = crown;
  const light = .28 * level + .2 * fraction(seed, 0, 4);
  for (let k = 0; k < leaves; k++) {
    const t = 1 - (k * .382 + .12 * fraction(seed, k, 23)) % 1;
    const leaf = joint.clone().lerp(end, t * (level >= .66 ? .8 : 1));
    const turn = yaw + k * 2.4 + fraction(seed, k, 1) - .5;
    const tilt = (bearing ? .12 : .37 * level - .32) - form.drop * (1 - level) * t + fraction(seed, k, 9) * .87;
    const span = (.38 + fraction(seed, k, 2) * .25) * (1.11 - .21 * t) * extent * (1.36 - .36 * detail);
    const snowy = snow > 0 && tilt > .1 && fraction(seed, k, 55) < snow;
    const tone = light + .32 * t + .2 * fraction(seed, k, 14);
    const color = snowy ? snowTint : palette[Math.floor(tone * palette.length)];
    const drop = dew && detail > .68 && !snowy && tilt < .02 && fraction(seed, k, 16) < .146;
    parts.leaf(leaf, turn, tilt, span, span * form.leafWidth, color,
      fraction(seed, k, 7) - .5, .66 + .5 * tone, 1 + form.drop * .6, drop ? .026 * extent : 0);
  }
}

// 主枝の両脇に実を支える小枝を一本ずつ置き、残りは房の外縁から梢へ巻き上げる。
function drawSprigs(parts, crown, branch, arm, tip, extent, seed) {
  const { form, bark, bend, bloom, tree, target, fruitStems } = crown;
  const main = branch.parent < 0;
  const supports = main ? 2 : 0, count = main ? 13 : 7;
  const outward = (2 - branch.direction) * Math.PI / 4;
  for (let j = 0; j < count; j++) {
    const bearing = j < supports;
    const level = bearing ? 0 : (j - supports) / (count - supports - 1);
    const turn = bearing ? (branch.index === j ? 1 : -1) * (.65 + 1.3 * fraction(seed, j, 1))
      : j * 2.4 + bend * 2 + .72 * fraction(seed, j, 1);
    const yaw = outward + turn;
    const start = arm(j === supports ? 1 : .7 - .26 * level + .29 * fraction(seed, j, 3));
    const reach = form.spread * ((bearing ? .93 : .79) + .32 * fraction(seed, j, 6)) * Math.sqrt(1 - .84 * level ** 2);
    const rise = bearing ? -.22 - .6 * form.drop + .4 * fraction(seed, j, 15)
      : form.rise * level - form.drop * (1 - level) ** 2 + .39 * (fraction(seed, j, 8) - .5);
    const end = radial(start, yaw, reach * extent, tip.y - start.y + rise * extent);
    // 左右の梢を幹の上へ寄せ、主枝の間にも葉を茂らせる。
    if (main) end.x += (tree.x + .5 - end.x) * .63 * level ** 2;
    const joint = radial(start.clone().lerp(end, .48), yaw + Math.PI / 2,
      (fraction(seed, j, 12) - .5) * .41 * extent, (.54 * form.drop * (1 - level) - .08) * extent);
    parts.rod(start, joint, .037 * extent, bark);
    parts.rod(joint, end, .018 * extent, bark);
    spray(parts, crown, extent, { joint, end, yaw, level, bearing, seed: seed ^ Math.imul(j, 5791) });
    if (crown.leaves) target(tree, end, .39 * extent);
    if (bearing) fruitStems[j * 2 + branch.index] = end;
    else if (bloom && j >= count - bloom.count && bloom.progress < .52) {
      parts.bloom(end, bloom.color, .145 * extent, 5, bloom.progress < .12 ? .16 : 1, .31 + .51 * fraction(seed, j, 4));
    }
  }
}

function orchard(parts, tree, season, snow, target, detail, dew, beds) {
  const center = rootAt(tree), scale = treeScale(tree);
  const form = treeAppearance(tree, season);
  const bark = new Color(form.bark);
  const shade = new Color(form.shade), light = new Color(form.light);
  const palette = Array.from({ length: 7 }, (_, i) => shade.clone().lerp(light, i / 6));
  // 寝床が隣り合う側は伸びた根を土に潜らせる。枝の分かれ目はマスの中心から測る。
  const bed = beds.find(n => Math.abs(n.x - tree.x) + Math.abs(n.y - tree.y) === 1);
  const base = bed ? offset(center, (tree.x - bed.x) * .46, 0, (tree.y - bed.y) * .46) : center;
  const branches = branchSegments(tree), tips = treePoints(tree, branches);
  const size = tree.growth;
  const bend = fraction(tree.shape, 93, 6) - .5;
  const fork = offset(center, -.8 * bend * scale, branches[0].from.z * (.91 - .14 * form.rise) * scale
    + trunkLift(tree), (.4 * fraction(tree.shape, 93, 7) - .2) * scale);
  const trunk = scale * (.08 + .127 * size) * (.86 + .15 * form.spread);
  parts.shade(base, scale * .98);
  const stem = parts.bough(base, fork, trunk, bend * tau, bark);
  for (let i = 0; i < 8; i++) {
    const angle = i * tau / 8 + bend + .28 * fraction(tree.shape, i, 18);
    const length = (.36 + .42 * fraction(tree.shape, i, 9)) * scale;
    const towardBed = bed && (bed.x - tree.x) * Math.sin(angle) + (bed.y - tree.y) * Math.cos(angle) > .2;
    const foot = radial(base, angle, towardBed ? .2 * length : length, -.1);
    parts.root(stem(.065 + .09 * fraction(tree.shape, i, 10)), foot,
      trunk * (.42 + .39 * fraction(tree.shape, i, 17)), bark);
    if (detail > .5 && !towardBed) {
      const p = radial(base, angle, trunk * 1.24, .04);
      for (let j = 0; j < 3; j++) parts.leaf(p, angle + j * 1.55, .46 + .17 * j,
        .16 * scale, .09 * scale, palette[(i + j) % palette.length]);
    }
  }
  target(tree, stem(.58), Math.max(.18, trunk * 1.75));
  const bloom = orchardBloom(tree);
  const leaves = Math.round(16 * (tree.vitality * season.foliage ** 1.65) * detail);
  const fruitStems = [];
  const crown = { tree, form, bark, bend, bloom, palette, leaves, detail, snow, dew, target, fruitStems };
  for (const branch of branches) {
    const { index: i, parent, length } = branch;
    if (!length) continue;
    const seed = tree.shape ^ (i * 11725);
    const source = parent === -1 ? stem(i === Number(bend > 0) ? .67 + Math.abs(bend) * .47 : .93) : tips[parent];
    const tip = tips[i];
    const width = trunk * (parent === -1 ? .57 : .29 * Math.min(1, length * 4));
    const arm = parts.bough(source, tip, width, tau * fraction(seed, i, 2), bark, true);
    const extent = parent < 0 ? scale : scale * .74 * Math.sqrt(length);
    target(tree, tip, extent * .69);
    drawSprigs(parts, crown, branch, arm, tip, extent, seed);
  }
  const ripe = Math.floor(tree.fruit);
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const stem = fruitStems[i] ?? tips[i % 2];
    const r = .15 * scale * (i < ripe ? 1 : .4 + .55 * (tree.fruit % 1));
    const p = offset(stem, -.052, -1.73 * r - .16 * scale, 0);
    parts.rod(stem, fruit(parts, p, r, i < ripe ? '#d54431' : '#9bb83a'), .013, '#553e26');
    if (dew && detail > .68) parts.oval(offset(p, 0, -r, 0), '#e4ebe9', .023, .036, .023, 'dew');
    target(tree, p, r + .04);
  }
}

function shrub(parts, bush, palette, season, target) {
  const base = rootAt(bush), s = .1 + .91 * bush.growth;
  parts.shade(base, s * .95);
  const count = Math.ceil(13 * bush.vitality * season.foliage);
  const blooms = bushFlowerStages(bush);
  target(bush, offset(base, 0, .44 * s, 0), .71 * s);
  for (let i = 0; i < 12; i++) {
    const a = tau * i / 12;
    const end = radial(base, a, s * (.23 + .48 * fraction(bush.shape, i, 4)),
      s * (.41 + .54 * fraction(bush.shape, i, 5)));
    parts.rod(base, end, .032 * s, shrubStem);
    for (let j = 0; j < count; j++) {
      const stem = base.clone().lerp(end, .2 + .8 * fraction(bush.shape, i, 13 + j));
      parts.leaf(stem, a + j * 2.4, .18 + .54 * Math.sin(j), s * .44, s * .41,
        palette[(i + j) % palette.length], .26 * Math.cos(i + j));
    }
    const stage = blooms[i];
    if (stage?.endsWith('seed')) parts.oval(end, stage === 'green-seed' ? '#828e35' : '#97542d', .055);
    else if (stage && stage !== 'spent') {
      parts.bloom(end, ['#fff5db', '#f5aec1', '#bdc7ff'][bush.kind], .145 * s, 5, stage === 'open' ? 1 : .29, .42);
    }
  }
}

function wildflower(parts, world, item, light, target, dew) {
  const head = flowerTip(item), { x, y, h } = flowerLayout(item);
  const base = point(x, 0, y), stem = '#53752a', s = FLOWER_SCALE;
  if (item.phase === 'dormant') {
    const snow = world.seasons.snow;
    const root = offset(base, 0, .01 - snow * .032, 0);
    const tint = mixColor('#847539', '#d2dce2', snow * .78);
    for (let j = 0; j < 6; j++) {
      const length = .12 + .105 * fraction(h, j, 5);
      parts.leaf(root, h + j * 2.4, .17 + j * .064, length * s, .117 * s, tint, 0, 1, .68);
    }
    parts.shade(base, .152 * s);
    target(item, head, .14);
    return;
  }
  const center = base.clone().lerp(head, .5);
  center.x += .065 * s * Math.sin(h);
  center.z -= .036 * s;
  const curve = t => base.clone().lerp(center, t).lerp(center.clone().lerp(head, t), t);
  const joint = curve(.49);
  let previous = base;
  for (let j = 1; j <= 7; j++) {
    const p = curve(j / 7);
    parts.rod(previous, p, (.017 - .003 * j / 7) * s, stem);
    previous = p;
  }
  const width = .16 + .23 * traitValue(item, 'leafWidth');
  for (let j = 0; j < 5; j++) {
    parts.leaf(curve(.11 + j * .097), h + j * 2.4, .47 + Math.sin(h + j) * .28,
      Math.min(head.y, (.42 - j * .033) * s), width * .86 * s, item.vitality < .4 ? '#92833c' : '#709337',
      .16 * Math.sin(h + j), 1, 1, dew && j === 3 ? .016 * s : 0);
  }
  if (item.phase === 'bloom' || item.phase === 'bud') {
    const form = blossomName(item.heritage);
    const color = item.heritage.color, radius = flowerRadius(item);
    const opening = item.phase === 'bud' ? .04 : Math.min(petalOpening(world, item, light),
      .39 + item.progress * 3, (1 - item.progress) * 4);
    const spread = form === '杯形' ? opening * .66 : opening;
    parts.oval(offset(head, 0, -.017 * s, -.01 * s), stem, .047 * s, .039 * s, .047 * s);
    parts.bloom(head, color, radius, petalCount(form), spread, .49 + .25 * Math.sin(h),
      item.pollen?.heritage.color, dew);
    if (traitValue(item, 'flowerCluster') > .66 && opening > .6) {
      for (const side of [-1, 1]) {
        const bud = offset(head, side * .23 * s, -.13 * s, .08 * s);
        parts.rod(joint, bud, .012 * s, stem);
        parts.bloom(bud, color, radius * .54, 5, spread, .4);
      }
    }
  } else if (item.phase === 'seed') parts.oval(head, item.progress < .5 ? '#899d4e' : '#b48043', flowerRadius(item));
  // 小さなつぼみも選びやすいように、クリック範囲は芯の周りに余裕を残す。
  target(item, head, .26);
}

function fallen(parts, world, near, target) {
  for (const wood of world.deadwood) {
    if (!near(wood) || !wood.remaining) continue;
    const base = rootAt(wood);
    const size = Math.sqrt(wood.remaining) * (.25 + wood.growth * .75);
    const top = offset(base, 0, .38 * size, 0);
    parts.rod(base, top, .19 * size, deadBark);
    parts.oval(top, '#d59b59', .15 * size, .052, .15 * size);
    const end = radial(base, wood.shape, 1.36 * size, .15 * size);
    parts.rod(radial(base, wood.shape, .29 * size, .15 * size), end, .15 * size, deadBark);
    target(wood, top, .27);
  }
  for (const seed of world.seeds) {
    if (!near(seed)) continue;
    const index = seed.x + seed.y * world.width;
    const variation = i => fraction(seed.heritage.family, index, i);
    const base = offset(rootAt(seed), (variation(0) - .5) * .52, 0, (variation(1) - .5) * .52);
    const p = offset(base, 0, seed.fruit ? .14 : .036, 0);
    parts.shade(base, seed.fruit ? .24 : .11, seed.fruit ? .24 : .15);
    if (seed.fruit) fruit(parts, p, .15, '#e55326');
    else parts.oval(p, mixColor('#724326', '#b8793d', variation(2)), .058, .043, .093);
    target(seed, p, .2);
  }
  for (const item of world.foodCaches) {
    if (!item.fruits.length || !near(item)) continue;
    const p = rootAt(item);
    for (let i = 0; i < 6; i++) parts.leaf(p, i * tau / 6, .31, .43, .36, '#879035');
    item.fruits.forEach(({ freshness }, i) => {
      const q = radial(p, tau / 3 * i, item.fruits.length > 1 ? .18 : 0, .19);
      fruit(parts, q, .15, mixColor('#874b28', '#ee4824', freshness));
    });
    target(item, offset(p, 0, .2, 0), .43);
  }
}

export function createGrove(scene) {
  const parts = createPlantParts(scene);
  const targets = [];
  const hidden = new WeakSet();
  const hiddenLanterns = new WeakSet(), hiddenFrames = new WeakSet();
  let previous, tick, cx, cz, radius, overview;
  const near = item => Math.abs(item.x - cx) <= radius && Math.abs(item.y - cz) <= radius;
  const visible = item => near(item) && !hidden.has(item);
  const details = { visible, lanterns: [] };
  function target(item, p, size) {
    targets.push({ x: p.x, y: p.y, z: p.z, radius: size, tile: { x: item.x, y: item.y } });
  }
  function rebuild(world) {
    targets.length = 0;
    parts.clear();
    const season = seasonInfo(world), light = daylight(world);
    const { hour } = dayInfo(world);
    const dew = season.temperature > 7 && (hour < 10 || hour >= 17 || world.weather === 'rain');
    for (const flower of world.flowers) {
      if (visible(flower)) wildflower(parts, world, flower, light, target, dew && !overview);
    }
    details.lanterns = drawLanterns(parts, world, visible, hiddenLanterns);
    parts.markWhole();
    // 季節の混色は従来の8bit単位で行い、描画用の色への変換は葉ごとに繰り返さない。
    const blend = seasonBlend(season.progress);
    const palette = shrubFoliage[season.index].map((color, i) =>
      new Color(mixColor(color, shrubFoliage[(season.index + 1) % 4][i], blend)));
    const beds = [...world.nests, ...world.abandonedNests].filter(n => n.leaves || n.twigs);
    for (const tree of world.trees) if (visible(tree)) {
      // 遠景では同じ小枝の先に幅広の葉を少数だけ残す。果柄と鳥の足場は不変。
      const distance = Math.hypot(tree.x - cx, tree.y - cz);
      const detail = overview ? .21 : Math.max(.19, Math.min(1, (14 - distance) / 8));
      orchard(parts, tree, season, world.seasons.snow, target, detail, dew && !overview, beds);
    }
    for (const bush of world.bushes) if (visible(bush)) shrub(parts, bush, palette, season, target);
    fallen(parts, world, near, target);
    if (world.campfire && near(world.campfire)) drawHearth(parts, world.campfire, target);
    drawHomes(parts, world, visible, target, hiddenFrames);
    parts.finish();
  }
  function setHidden(item, obscures, items = hidden) {
    if (obscures === items.has(item)) return false;
    if (obscures) items.add(item);
    else items.delete(item);
    return true;
  }
  function update({ world, center, range, targets: hits, camera, residents, watchedGuest }) {
    const x = Math.round(center.x), z = Math.round(center.z);
    const span = Math.ceil(range / 4) * 4 + 6;
    // 木と小花は株単位で隠す。視点を変えても遮る株が同じ間は再構築しない。
    const dx = camera.position.x - center.x, dz = camera.position.z - center.z;
    const distance = Math.max(.01, Math.hypot(dx, dz));
    let changed = false;
    for (const site of world.settlements) {
      const obscures = !!watchedGuest && !camera.isOrthographicCamera && blocksGuest(site, camera, watchedGuest);
      if (setHidden(site, obscures)) changed = true;
    }
    const subject = residents.find(r => r.figure.focused);
    parts.reveal(camera, subject, center);
    const fruit = subject?.rollingFruit?.clone().applyMatrix4(camera.matrixWorldInverse).negate();
    // 火を囲む子を映す間は、石の輪にかかる株を虫や選択位置ごと隠す。
    const fire = !camera.isOrthographicCamera && subject?.seated && world.campfire;
    for (const bush of world.bushes) {
      const overlaps = !!fire && Math.hypot(bush.x - fire.x, bush.y - fire.y) < .99 + bush.growth;
      if (setHidden(bush, overlaps)) changed = true;
    }
    for (const flower of world.flowers) {
      const obscures = !camera.isOrthographicCamera && Math.abs(flower.x - x) < distance + 3
        && Math.abs(flower.y - z) < distance + 3
        && (fire && Math.hypot(flower.x - fire.x, flower.y - fire.y) <= 1
          || parts.coversSubject(camera, flowerTip(flower), fruit, flowerRadius(flower)));
      if (setHidden(flower, obscures)) changed = true;
    }
    // 重なりを避けた後の足元で判定する。寝床では仲間も幹と同じ位置になることがある。
    const nearby = camera.isOrthographicCamera ? [] : residents.filter(r =>
      (r.x - center.x) ** 2 + (r.z - center.z) ** 2 < 8 ** 2);
    const watched = watchedHeads(camera, nearby, subject);
    for (const nest of world.nests) {
      const lamps = nest.repairs > 0 && nearby.length > 0 && (nearby.some(r => crossesLanterns(nest, r))
        || lanternsBlockFace(nest, p => parts.coversSubject(camera, p)));
      const frame = nest.furnishings?.frame > 0 && nearby.some(r => crossesFrame(nest, r));
      if (setHidden(nest, lamps, hiddenLanterns)) changed = true;
      if (setHidden(nest, frame, hiddenFrames)) changed = true;
    }
    for (const tree of world.trees) {
      const tx = tree.x + .5 - center.x, tz = tree.y + .5 - center.z;
      const depth = (tx * dx + tz * dz) / distance;
      const across = Math.abs(tx * dz - tz * dx) / distance;
      const scale = treeScale(tree);
      const obscures = !camera.isOrthographicCamera && depth > .71 && depth < distance + 1.6 * scale
        && (depth > distance * .37 && across < 3.1 + 1.6 * scale || across < .58 + 1.16 * scale)
        && depth / distance * camera.position.y < 4.26 * scale + trunkLift(tree);
      // 地面の材料を拾うときは、かがんで前へ出る顔の分だけ手元を空ける。
      const intersects = nearby.some(r => {
        const c = r.actor?.character;
        const reach = c?.action === 'gather' && !c.gatherTarget ? .12 : 0;
        return (tree.x + .5 - r.x) ** 2 + (tree.y + .5 - r.z) ** 2
          < (Math.min(.97, .45 * r.size + .31 * scale) + reach) ** 2;
      });
      const hide = obscures || intersects || watched.some(r => coversHead(camera, tree, scale, r));
      // 隣のマスから手を伸ばしている採取先は残す。
      const harvesting = hide && nearby.some(r => {
        const c = r.actor?.character;
        return r.fruitTree === tree || r.departureTree === tree
          || c?.action === 'gather' && c.gatherSource === 'tree' && c.gatherTarget?.id === tree.id;
      });
      if (setHidden(tree, hide && !harvesting)) changed = true;
    }
    if (changed || previous !== world || world.tick !== tick || cx !== x || cz !== z || radius !== span
      || overview !== camera.isOrthographicCamera) {
      previous = world;
      tick = world.tick;
      cx = x;
      cz = z;
      radius = span;
      overview = camera.isOrthographicCamera;
      rebuild(world);
    }
    for (const item of targets) hits.push(item);
    return details;
  }
  return { update, dispose: parts.dispose };
}
