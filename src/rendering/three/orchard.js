import { Color } from '../../vendor/three.module.js';
import { branchSegments } from '../../simulation/tree-structure.js';
import { orchardBloom } from '../orchard-bloom.js';
import { treeAppearance } from '../tree-appearance.js';
import { fraction, offset, point, radial, tau, treeScale, trunkLift } from './botany.js';

const snowTint = new Color('#e5edf0');
const rootAt = tree => point(tree.x + .5, 0, tree.y + .5);

// 枝の東・南・高さをワールド座標に直す。小鳥がとまる足場も同じ座標を使う。
export function branchTips(tree, branches = branchSegments(tree)) {
  const scale = treeScale(tree), lift = trunkLift(tree);
  return branches.map(({ to }) => offset(rootAt(tree), to.x * scale, to.z * scale * 1.14 + lift, to.y * scale));
}

export function fruit(parts, p, radius, color) {
  const angle = 2.4 * Math.sin(p.x + p.z);
  const stem = radial(p, angle, .046, radius * 1.73);
  parts.oval(p, color, radius, radius * .999, radius, 'berry');
  parts.rod(offset(p, 0, .78 * radius, 0), stem, .012, '#76583c');
  parts.leaf(stem, angle, -.13, radius * 1.65, radius * .96, '#80a547');
  return stem;
}

function bearFruit({ tree, parts, scale, form, tips, fruitStems, target, dew }) {
  const ripe = Math.floor(tree.fruit);
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const stem = fruitStems[i] ?? tips[i % 2];
    const r = trunks[form.kind].fruit * scale * (i < ripe ? 1 : .4 + .55 * (tree.fruit % 1));
    const hang = (.065 + .18 * fraction(tree.shape, i, 61)) * scale;
    const p = offset(stem, -.052, -1.73 * r - hang, 0);
    parts.rod(stem, fruit(parts, p, r, i < ripe ? '#d54431' : '#9bb83a'), .013, '#553e26');
    if (dew) parts.oval(offset(p, 0, -r, 0), '#e4ebe9', .023, .036, .023, 'dew');
    target(tree, p, r + .04);
  }
}

function rootFlare({ parts, tree, scale, form, palette, detail, target }, stem, base, trunk, bed) {
  const height = stem(1).y;
  parts.shade(base, scale * .98);
  for (let i = 0; i < 8; i++) {
    const angle = i * tau / 8 + .38 * fraction(tree.shape, i, 18);
    const length = (.36 + .42 * fraction(tree.shape, i, 9)) * scale;
    const towardBed = bed && (bed.x - tree.x) * Math.sin(angle) + (bed.y - tree.y) * Math.cos(angle) > .2;
    const foot = radial(base, angle, towardBed ? .2 * length : length, -.1);
    parts.root(stem(Math.min(.58 * scale / height, .065 + .09 * fraction(tree.shape, i, 10))), foot,
      trunk * (.42 + .39 * fraction(tree.shape, i, 17)), form.kind === 'birch' ? '#897465' : form.bark);
    if (detail > .5 && !towardBed) {
      const p = radial(base, angle, trunk * 1.24, .04);
      for (let j = 0; j < 3; j++) parts.leaf(p, angle + j * 1.55, .46 + .17 * j,
        .16 * scale, .09 * scale, palette[(i + j) % palette.length]);
    }
  }
  target(tree, stem(Math.min(1.33 * scale / height, .58)), Math.max(.18, trunk * 1.75));
}

function shoot(crown, p, yaw, pitch, length, exposure, seed, i, style = crown.form.kind) {
  const { form, palette, snow, dew, parts, scale } = crown;
  const tone = Math.max(0, Math.min(1, exposure + .31 * fraction(seed, i, 13) - .13));
  const snowy = pitch > .08 && snow > 0 && fraction(seed, i, 55) < snow;
  const wet = dew && !snowy && pitch < .16 && fraction(seed, i, 16) < .13;
  const color = snowy ? snowTint : palette[Math.round(tone * (palette.length - 1))];
  parts.shoot(style, p, yaw, pitch, (fraction(seed, i, 7) - .5) * 1.48, length,
    form.leafWidth, color, .68 + .49 * tone, wet ? .021 * scale : 0, crown.detail < .65);
}

// 外側の枝から垂れる長い葉と、付け根に残る短い葉を重ねる。
function curtain(crown, end, yaw, extent, light, seed) {
  const { form, detail, density, target, tree } = crown;
  const reach = form.drop * extent * (.69 + .54 * fraction(seed, 0, 34));
  for (let k = 0; k < Math.ceil(3 * density * (.22 + .78 * detail)); k++) {
    const angle = yaw + k * 2.4;
    const pitch = -1.38 + .16 * Math.cos(angle) + .16 * k;
    shoot(crown, end, angle, pitch, reach * (1 - k * .14), light + .11, seed, k, 'trail');
  }
  if (density > 0) target(tree, offset(end, 0, -.61 * reach, 0), reach * .42);
}

function blossom({ parts, bloom }, end, seed, i, extent) {
  if (bloom && i < bloom.count && bloom.progress < .52) {
    parts.bloom(end, bloom.color, .142 * extent, 5, bloom.progress < .12 ? .16 : 1, .42 + .52 * fraction(seed, i, 4));
  }
}

// 一つの枝の先に複数の小枝を扇状に展開する。花と実は葉の密度や視点に依存しない。
function tuft(crown, arm, yaw, extent, key, branch) {
  const { form, parts, tree, scale, density, detail, fruitStems, target, tips } = crown;
  const seed = tree.shape ^ Math.imul(key, 11725);
  const willow = form.kind === 'willow', birch = form.kind === 'birch';
  const count = willow ? 8 : form.kind === 'oak' ? 7 : 6;
  const shoots = Math.ceil((willow ? 4 : 5) * density * (.26 + .74 * detail));
  for (let j = 0; j < count; j++) {
    const id = seed ^ Math.imul(j, 5791);
    const level = j / (count - 1);
    const fruiting = branch?.parent === -1 && (j === 0 || j === 2);
    const turn = fruiting ? (j === 0 ? 1 : -1) * (.31 + 1.56 * fraction(id, 0, 1))
      : j * 2.4 + fraction(id, 0, 1) - .5;
    const a = yaw + turn;
    const base = arm(.71 + .29 * fraction(id, 0, 2));
    const width = (birch ? .48 : .69) * (.78 + .48 * fraction(id, 0, 3));
    const rise = fruiting ? -.4 + .64 * fraction(id, 0, 5)
      : .6 * level - .23 + .29 * fraction(id, 0, 5);
    const end = radial(base, a, width * (1 - .56 * level) * extent, rise * extent);
    const joint = radial(base.clone().lerp(end, .5), a + 1.57, (.2 * fraction(id, 0, 12) - .1) * extent,
      (willow ? .16 : .18 * fraction(id, 0, 6) - .12) * extent);
    parts.rod(base, joint, .03 * extent, form.bark);
    parts.rod(joint, end, .016 * extent, form.bark);
    const light = .24 + .25 * level + .14 * (end.y - tips[0].y) / scale;
    for (let k = 0; k < shoots; k++) {
      const t = 1 - (k * 3 % 5) * .18;
      const turn = a + k * 2.4 + .86 * fraction(id, k, 1) - .43;
      const pitch = .57 * level + .78 * fraction(id, k, 9) - .27 - (willow ? .21 : form.drop) * (1 - level);
      const size = (.58 + .32 * fraction(id, k, 2)) * (1.26 - .26 * detail) * extent;
      shoot(crown, joint.clone().lerp(end, t), turn, pitch, size, light + .15 * t, id, k);
    }
    if (density > 0) target(tree, end, .52 * extent);
    if (willow && !fruiting && level < .86) curtain(crown, end, a, extent, light, id);
    if (fruiting) fruitStems[branch.index + j] = end;
    if (branch && j >= 3) blossom(crown, end, id, j - 3, extent);
  }
}

// 主枝の途中からも葉を出す。節ごとに左右へ開く一段の針葉。
function frond(crown, arm, yaw, extent, key) {
  const { tree, density, detail, tips, scale, target } = crown;
  const seed = tree.shape ^ Math.imul(key, 17683);
  const end = arm(1);
  const count = Math.ceil(9 * density * (.27 + .73 * detail));
  const light = .43 + .13 * (end.y - tips[0].y) / scale;
  for (let i = 0; i < count; i++) {
    const t = 1 - (i * 4 % 9) * .104;
    const p = arm(t);
    const a = yaw + (i % 2 ? 1 : -1) * (i ? .68 + .54 * fraction(seed, i, 5) : 0);
    const tilt = .21 + .44 * fraction(seed, i, 6) - .45 * t;
    const length = (.61 + .28 * fraction(seed, i, 8)) * (1.25 - .25 * detail) * extent;
    shoot(crown, p, a, tilt, length, light + .26 * t, seed, i);
  }
  if (density > 0) target(tree, end, .48 * extent);
}

// イチイは幹を梢まで通し、上へ行くほど短い枝を輪生させる。
function evergreen(crown, stem, angle) {
  const { tree, scale, form, parts, fruitStems } = crown;
  for (let tier = 0; tier < 6; tier++) {
    const level = tier / 6;
    const count = 7 - Math.floor(tier * .51);
    for (let j = 0; j < count; j++) {
      const key = 10 + tier * 7 + j;
      const a = angle + 2.4 * tier + tau * j / count + fraction(tree.shape, key, 3) * .36;
      const source = stem(.39 + .61 * level + .043 * fraction(tree.shape, key, 6));
      const reach = (1.26 - level) * form.spread * (.84 + .35 * fraction(tree.shape, key, 4));
      const tip = radial(source, a, reach * scale, (.18 * level - .21 + .27 * fraction(tree.shape, key, 7)) * scale);
      const arm = parts.bough(source, tip, (.067 - .04 * level) * scale, a, form.bark, 'arm');
      frond(crown, arm, a, scale * (1.16 - .43 * level), key);
      if (tier === 0 && j % 2 === 0) fruitStems[j / 2] = tip;
      if (tier === 2 || tier === 3) blossom(crown, tip, tree.shape, j, scale);
    }
  }
  for (let i = 0; i < Math.ceil(12 * crown.density); i++) {
    shoot(crown, stem(.98 - .012 * i), angle + 2.4 * i, 1.41 - .1 * i, .5 * scale, .84, tree.shape, i);
  }
  crown.target(tree, stem(1), .4 * scale);
}

// 幹の太さと最初に大枝を分ける高さ。高さは保存された主枝の到達点に対する比率。
const trunks = {
  apple:   { radius: .25, fork: .48, lean: .32, arms: 5, fruit: .15 },
  zelkova: { radius: .22, fork: .51, lean: .15, arms: 7, fruit: .13 },
  birch:   { radius: .106, fork: .94, lean: .24, arms: 5, fruit: .105 },
  willow:  { radius: .27, fork: .65, lean: .39, arms: 6, fruit: .137 },
  yew:     { radius: .184, fork: 1, lean: .075, fruit: .112 },
  oak:     { radius: .34, fork: .55, lean: .35, arms: 6, fruit: .15 },
  rowan:   { radius: .14, fork: .76, lean: .24, arms: 5, fruit: .109 },
};

function broadleaf(crown, stems, angle, trunk) {
  const { tree, form, scale, parts, tips } = crown;
  const { kind, rise, spread, bark } = form;
  const count = trunks[kind].arms;
  const center = rootAt(tree);
  const fan = kind === 'zelkova', low = kind === 'apple' || kind === 'oak';
  const grouped = stems.length > 1;
  for (let i = 0; i < count; i++) {
    const a = angle + 2.4 * i + .58 * fraction(tree.shape, i, 34);
    const stem = stems[i % stems.length];
    const top = i === 0;
    const level = top ? 1 : .28 + .54 * fraction(tree.shape, i, 35);
    const width = (.76 + .4 * fraction(tree.shape, i, 36)) * spread;
    const reach = top ? .21 : (fan || kind === 'oak' ? 1.23 : 1.18 - .39 * level) * width;
    const sag = kind === 'oak' ? .38 : top ? .11 : low ? .64 : .32;
    const height = tips[0].y + (rise * level - sag) * scale;
    const end = radial(center, a, reach * scale, height);
    const continuation = i < stems.length;
    const base = stem(continuation ? .97 : .53 + .41 * fraction(tree.shape, i, 37));
    const elbow = base.clone().lerp(end, .56);
    const swing = (fraction(tree.shape, i, 38) - .5) * .52;
    const joint = radial(elbow, a + 1.57, swing * scale, (kind === 'willow' ? .42 : low ? -.21 : -.08) * scale);
    const widthAtBase = trunk * (continuation ? .68 : grouped ? .44 : .38);
    const branch = parts.bough(base, joint, widthAtBase, a, bark, 'arm');
    const arm = parts.bough(branch(.96), end, widthAtBase * .44, a + 2, kind === 'birch' ? '#8f8065' : bark, 'arm');
    tuft(crown, arm, a, (grouped ? .9 : fan ? .88 : 1) * scale, 20 + i);
  }
}

// 保存枝を幹から小鳥の足場へつなぎ、子枝は親の先端から伸ばす。
function savedBranches(crown, stems, branches, trunk) {
  const { tree, form, parts, scale, tips, target } = crown;
  const yew = form.kind === 'yew';
  for (const branch of branches) {
    const { index, parent, direction, length } = branch;
    if (!length) continue;
    const main = parent < 0, a = (2 - direction) * Math.PI / 4;
    const stem = stems.length === 3 ? stems[1 + index % 2] : stems[index % stems.length];
    const start = main ? stem(yew ? .69 : .66 + .31 * fraction(tree.shape, index, 42)) : tips[parent];
    const tip = tips[index], extent = main ? scale : scale * .74 * Math.sqrt(length);
    const width = trunk * (main ? yew ? .32 : .53 : .21 * Math.min(1, length * 4));
    const arm = parts.bough(start, tip, width, a + 1, form.bark, 'arm');
    target(tree, tip, .69 * extent);
    if (yew) frond(crown, arm, a, extent, index);
    else tuft(crown, arm, a, extent * Math.min(1, form.spread), index, branch);
  }
}

export function orchard(parts, tree, season, snow, target, detail, dew, beds) {
  const center = rootAt(tree), scale = treeScale(tree);
  const form = treeAppearance(tree, season);
  const { kind, bark } = form;
  const shade = new Color(form.shade), light = new Color(form.light);
  const palette = Array.from({ length: 11 }, (_, i) => shade.clone().lerp(light, i / 10));
  const branches = branchSegments(tree), tips = branchTips(tree, branches);
  const density = tree.vitality * (kind === 'yew' ? 1 : season.foliage ** 2);
  const crown = { tree, parts, scale, form, palette, tips, target, density, detail, snow,
    dew: dew && detail > .68, bloom: orchardBloom(tree), fruitStems: [] };
  // 寝床に向かう根は土に潜らせる。主枝の先はマスの中心を基準に保つ。
  const bed = beds.find(n => Math.abs(n.x - tree.x) + Math.abs(n.y - tree.y) === 1);
  const base = bed ? offset(center, (tree.x - bed.x) * .46, 0, (tree.y - bed.y) * .46) : center;
  const { radius, fork, lean } = trunks[kind];
  const trunk = scale * radius * (.46 + .54 * tree.growth);
  const angle = tau * fraction(tree.shape, 93, 6);
  const height = tips[0].y * fork + (kind === 'yew' ? form.rise * scale : 0);
  const end = radial(center, angle, lean * scale, height);
  const stem = parts.bough(base, end, trunk, angle, bark, kind === 'yew' ? 'leader' : kind === 'birch' ? 'whiteBark' : 'bough');
  rootFlare(crown, stem, base, trunk, bed);
  const stems = [stem];
  if (kind === 'birch' || kind === 'rowan') {
    const birch = kind === 'birch';
    for (const side of birch ? [-1, 1] : [1]) {
      const a = side * Math.PI / 2 + .67 * Math.sin(angle);
      const p = radial(center, a, (.59 + .32 * fraction(tree.shape, side, 19)) * scale, height * (.79 + side * .09));
      stems.push(parts.bough(stem(.038), p, trunk * .78, a, bark, birch ? 'whiteBark' : 'bough'));
    }
  }
  if (kind === 'yew') evergreen(crown, stem, angle);
  else broadleaf(crown, stems, angle, trunk);
  savedBranches(crown, stems, branches, trunk);
  bearFruit(crown);
}
