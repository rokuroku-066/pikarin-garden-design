import { mixColor, petalColor } from '../../core/color.js';
import { branchSegments } from '../../simulation/tree-structure.js';
import { traitValue } from '../../simulation/heritage.js';
import { daylight, seasonInfo } from '../../simulation/time.js';
import { petalOpening } from '../../simulation/petals.js';
import { blossomName, flowerLayout } from '../wildflowers.js';
import { seasonBlend } from '../seasons.js';
import { orchardBloom } from '../orchard-bloom.js';
import { bushFlowerStages } from '../bush-flowers.js';
import { createPlantParts, fraction, offset, point, radial, tau } from './botany.js';
import { drawHomes } from './homes.js';

const foliage = [
  ['#55782e', '#82a73d', '#9dbf42', '#456c32', '#628f35'],
  ['#346030', '#528332', '#7ba939', '#27533c', '#396e2e'],
  ['#ad5724', '#d58318', '#ebad22', '#90452a', '#be5021'],
  ['#746947', '#857343', '#bca15b', '#584e36', '#7c6e3b'],
];
const bark = '#88583a';
const rootAt = item => point(item.x + .5, 0, item.y + .5);
const treeScale = tree => (.19 + .81 * tree.growth) * (1 + (tree.giant ?? 0));

// 枝の東・南・高さをワールド座標に直す。小鳥がとまる足場も同じ座標を使う。
function treePoints(tree, branches) {
  const scale = treeScale(tree);
  return branches.map(({ to }) => offset(rootAt(tree), to.x * scale, to.z * scale * 1.14, to.y * scale));
}

export function branchTips(tree) {
  return treePoints(tree, branchSegments(tree));
}

export function flowerTip(flower) {
  const { x, y, h } = flowerLayout(flower, 12);
  const height = (.45 + .32 * traitValue(flower, 'height'))
    * (flower.phase === 'sprout' ? .25 + flower.progress * .55 : flower.phase === 'dormant' ? .05 : 1);
  return point(x / 12 + .09 * Math.cos(h), height, y / 12 + .085 * Math.sin(h));
}

function fruit(parts, p, radius, color) {
  const stem = offset(p, .032, radius * 1.58, 0);
  parts.oval(p, color, radius, radius * 1.08, radius, 'berry');
  parts.rod(offset(p, 0, .86 * radius, 0), stem, .014, '#745137');
  parts.leaf(stem, 1.18, -.22, radius * 1.36, radius * .99, '#79a435');
  return stem;
}

function orchard(parts, tree, palette, season, snow, target, detail) {
  const base = rootAt(tree), scale = treeScale(tree);
  const branches = branchSegments(tree), tips = treePoints(tree, branches);
  const size = tree.growth;
  const bend = fraction(tree.shape, 93, 6) - .5;
  const fork = offset(base, -.65 * bend * scale, branches[0].from.z * .85 * scale, .08 * scale);
  const trunk = scale * (.08 + .127 * size);
  parts.shade(base, scale * .98);
  const stem = parts.bough(base, fork, trunk, bend * tau, bark);
  for (let i = 0; i < 6; i++) {
    const foot = radial(base, i * tau / 6 + bend, (.31 + .29 * fraction(tree.shape, i, 9)) * scale, -.09);
    parts.rod(stem(.11 + .12 * fraction(tree.shape, i, 10)), foot, trunk * .65, bark);
  }
  target(tree, stem(.58), Math.max(.18, trunk * 1.75));
  const bloom = orchardBloom(tree);
  const density = tree.vitality * season.foliage ** 1.65;
  const leafSize = .75 + .48 * traitValue(tree, 'leafWidth');
  const fruitStems = [];
  for (const [i, { parent, length }] of branches.entries()) {
    if (!length) continue;
    const seed = tree.shape ^ (i * 11725);
    const source = parent === -1 ? stem(i === Number(bend > 0) ? .62 + Math.abs(bend) * .28 : 1) : tips[parent];
    const tip = tips[i];
    const width = trunk * (parent === -1 ? .57 : .29 * Math.min(1, length * 4));
    const arm = parts.bough(source, tip, width, tau * fraction(seed, i, 2), bark);
    const extent = parent < 0 ? scale : scale * (.36 + .38 * length);
    target(tree, tip, extent * .69);
    // 枝先の房は、葉の数が減っても個々の小枝と果柄の位置を変えない。
    const sprigs = parent < 0 ? 13 : 7;
    for (let j = 0; j < sprigs; j++) {
      const yaw = j * 2.4 + 2 * bend + i * Math.PI;
      const start = arm(.49 + fraction(seed, j, 3) * .51);
      const rise = -.1 + .98 * fraction(seed, j, 8);
      const end = radial(start, yaw, (.52 + fraction(seed, j, 6) * .56) * extent, rise * extent);
      const joint = start.clone().lerp(end, .48);
      joint.y -= .12 * extent;
      parts.rod(start, joint, .041 * extent, bark);
      parts.rod(joint, end, .026 * extent, bark);
      if (parent < 0 && (j === 1 || j === 3)) fruitStems[(j - 1) + i] = end;
      const leaves = Math.round(18 * density * detail);
      for (let k = 0; k < leaves; k++) {
        const id = 30 * j + k;
        const leaf = joint.clone().lerp(end, fraction(seed, id, 23));
        const turn = yaw + (fraction(seed, id, 1) - .5) * 5.1;
        const tilt = -.47 + fraction(seed, id, 9) * 1.68;
        const span = (.29 + fraction(seed, id, 2) * .29) * extent * (1.43 - .43 * detail);
        const snowy = snow > 0 && tilt > .1 && fraction(seed, id, 55) < snow;
        const color = snowy ? '#e5edf0' : palette[Math.floor(fraction(seed, id, 4) * palette.length)];
        parts.leaf(leaf, turn, tilt, span, span * leafSize * .89, color,
          fraction(seed, id, 7) - .5, .72 + rise * .44);
      }
      if (bloom && j < bloom.count && bloom.progress < .52) {
        parts.bloom(end, bloom.colors.p, .135 * scale, 5, bloom.progress < .12 ? .16 : 1, .5);
      }
    }
  }
  const ripe = Math.floor(tree.fruit);
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const stem = fruitStems[i] ?? tips[i % 2];
    const r = .16 * scale * (i < ripe ? 1 : .4 + .55 * (tree.fruit % 1));
    const p = offset(stem, -.032, -1.58 * r - .16 * scale, 0);
    parts.rod(stem, fruit(parts, p, r, i < ripe ? '#ec3822' : '#9bb83a'), .013, '#553e26');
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
    parts.rod(base, end, .032 * s, '#6a6131');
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

const counts = { '四弁': 4, '八重': 10, '星形': 6 };
function wildflower(parts, world, item, light, target) {
  const head = flowerTip(item), { x, y, h } = flowerLayout(item, 12);
  const base = point(x / 12, 0, y / 12), stem = '#53752a';
  if (item.phase === 'dormant') {
    parts.oval(head, '#9b7042', .055);
    target(item, head, .14);
    return;
  }
  const joint = base.clone().lerp(head, .49);
  joint.x += .05 * Math.sin(h);
  parts.rod(base, joint, .021, stem);
  parts.rod(joint, head, .016, stem);
  const width = .16 + .23 * traitValue(item, 'leafWidth');
  for (let j = 0; j < 5; j++) {
    parts.leaf(base.clone().lerp(joint, .13 + j * .2), h + j * 2.4, .54 + Math.sin(h + j) * .43,
      Math.min(head.y, .36 - j * .028), width * .86, item.vitality < .4 ? '#92833c' : '#82a934');
  }
  if (item.phase === 'bloom' || item.phase === 'bud') {
    const form = blossomName(item.heritage);
    const color = petalColor(item), size = .182 + item.vitality * .082;
    const opening = item.phase === 'bud' ? .04 : Math.min(petalOpening(world, item, light),
      .39 + item.progress * 3, (1 - item.progress) * 4);
    const spread = form === '杯形' ? opening * .66 : opening;
    const radius = item.phase === 'bud' ? size * (.3 + .38 * item.progress) : size;
    parts.bloom(head, color, radius, counts[form] ?? 5, spread, .28, item.pollen?.heritage?.color);
    if (traitValue(item, 'flowerCluster') > .66 && opening > .6) {
      for (const side of [-1, 1]) {
        const bud = offset(head, side * .23, -.13, .08);
        parts.rod(joint, bud, .012, stem);
        parts.bloom(bud, color, radius * .54, 5, spread, .4);
      }
    }
  } else if (item.phase === 'seed') parts.oval(head, item.progress < .5 ? '#899d4e' : '#b48043', .068);
  target(item, head, .26);
}

function fallen(parts, world, near, target) {
  for (const wood of world.deadwood) {
    if (!near(wood) || !wood.remaining) continue;
    const base = rootAt(wood);
    const size = Math.sqrt(wood.remaining) * (.25 + wood.growth * .75);
    const top = offset(base, 0, .38 * size, 0);
    parts.rod(base, top, .19 * size, bark);
    parts.oval(top, '#d59b59', .15 * size, .052, .15 * size);
    const end = radial(base, wood.shape, 1.36 * size, .15 * size);
    parts.rod(radial(base, wood.shape, .29 * size, .15 * size), end, .15 * size, bark);
    target(wood, top, .27);
  }
  for (const seed of world.seeds) {
    if (!near(seed)) continue;
    const p = offset(rootAt(seed), 0, seed.fruit ? .16 : .045, 0);
    if (seed.fruit) fruit(parts, p, .15, '#e55326');
    else parts.oval(p, '#a16630', .062, .056, .093);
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
  let previous, tick, cx, cz, radius, overview;
  function target(item, p, size) {
    targets.push({ x: p.x, y: p.y, z: p.z, radius: size, tile: { x: item.x, y: item.y } });
  }
  function rebuild(world) {
    targets.length = 0;
    parts.clear();
    const near = item => Math.abs(item.x - cx) <= radius && Math.abs(item.y - cz) <= radius;
    const season = seasonInfo(world), light = daylight(world);
    const palette = foliage[season.index].map((color, i) =>
      mixColor(color, foliage[(season.index + 1) % 4][i], seasonBlend(season.progress)));
    for (const tree of world.trees) if (near(tree)) {
      // 遠景では同じ小枝の先に幅広の葉を少数だけ残す。果柄と鳥の足場は不変。
      const distance = Math.hypot(tree.x - cx, tree.y - cz);
      const detail = overview ? .21 : Math.max(.19, Math.min(1, (14 - distance) / 8));
      orchard(parts, tree, palette, season, world.seasons.snow, target, detail);
    }
    for (const bush of world.bushes) if (near(bush)) shrub(parts, bush, palette, season, target);
    for (const flower of world.flowers) if (near(flower)) wildflower(parts, world, flower, light, target);
    fallen(parts, world, near, target);
    drawHomes(parts, world, near, target);
    parts.finish();
  }
  function update({ world, center, range, targets: hits, camera, residents }) {
    const x = Math.round(center.x), z = Math.round(center.z);
    const span = Math.ceil(range / 4) * 4 + 6;
    if (previous !== world || world.tick !== tick || cx !== x || cz !== z || radius !== span
      || overview !== camera.isOrthographicCamera) {
      previous = world;
      tick = world.tick;
      cx = x;
      cz = z;
      radius = span;
      overview = camera.isOrthographicCamera;
      rebuild(world);
    }
    parts.reveal(camera, residents.find(r => r.figure.focused), center);
    for (const item of targets) hits.push(item);
  }
  return { update, dispose: parts.dispose };
}
