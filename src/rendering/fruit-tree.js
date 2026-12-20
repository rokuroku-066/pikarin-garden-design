import { mixColor } from '../core/color.js';
import { clamp } from '../core/config.js';
import { traitValue } from '../simulation/heritage.js';
import { branchSegments, structureBlend, treeCrownLobes } from '../simulation/tree-structure.js';
import { leafCluster } from './foliage.js';

// 葉の上面には光の斑を置き、下端は小さな房ごとに切れ込みを入れる。
const drawLeaves = leafCluster([
  '        3333         ',
  '     32334433332     ',
  '    3443332333322    ',
  '  3323333223332232   ',
  '  44332333222232221  ',
  ' 3323332223322223111 ',
  '23222222322211122212 ',
  '222232222211222222110',
  '212222212221221111110',
  ' 1121121121111221100 ',
  ' 011111011111111010  ',
  '  0011001121011100   ',
  '    000 01110000     ',
  '         000         ',
]);

export function treeLine(paint, from, to) {
  const x0 = Math.round(from.x), y0 = Math.round(from.y);
  const dx = Math.round(to.x) - x0, dy = Math.round(to.y) - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let step = 0; step <= steps; step++) paint(Math.round(x0 + dx * step / steps), Math.round(y0 + dy * step / steps));
}

/** 幹と枝は成長量だけで配置し、季節や衰弱で変わる葉の面積から切り離す。 */
export function fruitTreeGeometry(tree, base, scene, shape, sway, foliage) {
  const { x, y, growth, leafScale } = base;
  const { tile, offsetX, offsetY, pixelWidth } = scene;
  const tall = traitValue(tree, 'height') - .5, broad = traitValue(tree, 'branchSpread') - .5;
  // 全景の外縁では、広葉の張り出しと幹の傾き・揺れを含めて余白に収める。
  const room = Math.min(x + offsetX, pixelWidth - 1 - x - offsetX);
  const scale = 1 + (tree.giant ?? 0);
  const height = Math.min(y + offsetY - 2, Math.round(base.height * (1.12 + tall * .15) * scale));
  const width = Math.min(Math.floor((room - 4) / 1.12), Math.round(base.width * (1.04 + broad * .2 - tall * .14) * scale));
  const lean = ((shape >>> 8) % 7 - 3) * growth * tile / 12;
  const highSide = shape & 1 ? -1 : 1;
  const point = (dx, up) => ({ x: x + Math.round(dx * width + lean * up), y: y - Math.round(up * height) });
  const fork = { x: x + Math.round(lean * .65), y: y - Math.round(height * .23) };
  const upperFork = { x: fork.x, y: y - Math.round(height * .32) };
  const leader = point(-highSide * .12, .54);
  const top = point(((shape >>> 14) % 7 - 3) * .075, .81);
  const lift = .025 + ((shape >>> 6) % 4) * .014;
  const limbs = [-1, 1].map(side => {
    const level = side * highSide;
    return {
      from: level > 0 ? upperFork : fork,
      bend: point(side * (.39 + level * .04), .385 + level * .045),
      tip: point(side * (.59 + level * .04), .57 + level * lift),
      shoulder: point(side * .38, .73 + level * lift),
    };
  });
  const anchors = limbs.map(limb => limb.tip);
  const lines = [], clusters = [];
  // 季節の房を整数ドットで決めた後に縮め、衰弱の境界で半画素をまたがないようにする。
  const radius = extent => Math.round(Math.round(extent * base.leafWidth / base.width) * leafScale);
  function cluster(center, span, depth, light, reverse) {
    clusters.push({ x: center.x + sway, y: center.y, light, reverse,
      rx: radius(width * span), ry: radius(height * depth) });
  }
  // 主枝の先から子枝を伸ばし、房もその方向へ寄せる。
  const sides = anchors.map(anchor => ({ ...anchor }));
  for (const segment of branchSegments(tree)) {
    if (segment.parent < 0) continue;
    const from = anchors[segment.parent];
    const dx = Math.round((segment.to.x - segment.from.x) * tile);
    const dy = Math.round(((segment.to.y - segment.from.y) * .5 - (segment.to.z - segment.from.z)) * tile);
    if (!dx && !dy) continue;
    lines.push({ from, to: { x: from.x + dx, y: from.y + dy } });
    sides[segment.parent].x += Math.round(dx * .35);
    sides[segment.parent].y += Math.round(dy * .35);
  }
  // 子枝が外へ伸びても、最も広い葉の半径と風の揺れ、余白1pxを確保する。
  // 季節や衰弱で葉が減っても、房を支える枝や実の位置は動かさない。
  const clearance = Math.ceil(width * .5) + 2;
  for (const side of sides) side.x = clamp(side.x, clearance - offsetX, pixelWidth - 1 - offsetX - clearance);
  for (const [i, { bend, tip, shoulder }] of limbs.entries()) {
    lines.push({ from: tip, to: sides[i] }, { from: leader, to: shoulder });
    cluster(shoulder, .45, .18, 0, i === 1);
    // 主枝の外へ張り出した小さな葉先。どちらに出るかは木ごとに固定する。
    if (growth > .35 && (shape >>> 10) % 3 !== i) {
      const sprig = point(i ? .77 : -.77, .45 + (shape >>> 4) % 3 * .025);
      lines.push({ from: bend, to: sprig });
      cluster(sprig, .21, .08, 0, i === 0);
    }
  }
  cluster(top, .49, .19, 2, (shape & 16) !== 0);
  for (const [i, side] of sides.entries()) cluster(side, .45, .17, 1, i === 1);
  const front = point(-highSide * .07, .58 + (shape >>> 19) % 4 * .017);
  lines.push({ from: leader, to: front });
  cluster(front, .43, .16, 1, (shape & 32) !== 0);

  // 実がなくても支持枝を残す。実の位置を房ごとに分け、同じ房で重ねない。
  const fruits = [...sides, front, top, ...limbs.map(limb => limb.shoulder)].map((center, i) => {
    const dx = center === front ? 0 : (shape >>> (i * 3)) % 5 - 2;
    const tip = { x: center.x + sway + dx, y: center.y + Math.round(height * .085) };
    // 狭幅でも中央の実と左右の実の間に1ドット残す。
    if (i === 0) tip.x = Math.min(tip.x, front.x + sway - 4);
    if (i === 1) tip.x = Math.max(tip.x, front.x + sway + 4);
    lines.push({ from: center, to: tip });
    return { x: tip.x - 2, y: tip.y - 3 };
  });
  const bounds = { left: x - tile, right: x + tile, top: y - height, bottom: y + 2 };
  for (const { x, y, rx = 0, ry = 0 } of [...clusters, ...lines.map(line => line.to)]) {
    bounds.left = Math.min(bounds.left, x - rx - 3);
    bounds.right = Math.max(bounds.right, x + rx + 3);
    bounds.top = Math.min(bounds.top, y - ry - 2);
  }
  const ground = treeCrownLobes(tree, foliage).reduce((point, lobe) => ({
    x: point.x + lobe.x * lobe.weight, y: point.y + lobe.y * lobe.weight,
  }), { x: 0, y: 0 });
  return { ...base, tile, height, width, scale, fork, upperFork, leader, top, anchors, limbs, lines, clusters, fruits, bounds,
    ground, blend: structureBlend(tree), shadowWidth: radius(width),
    shadowHeight: Math.max(1, radius(height * .13)) };
}

const bark = '#624534', wood = '#996541', light = '#c88e51';

function drawWood(ctx, tree, palette) {
  const { x, y, growth, tile, fork, upperFork, leader, top, limbs, lines } = tree;
  const radius = Math.max(1, Math.round((tile / 12 + growth * 2.7) * tree.scale));
  const twig = (px, py) => ctx.fillRect(px, py, 1, 1);
  ctx.fillStyle = bark;
  for (const line of lines) treeLine(twig, line.from, line.to);
  function branch(from, to, size) {
    ctx.fillStyle = bark;
    const offset = Math.floor(size / 2);
    treeLine((px, py) => ctx.fillRect(px - offset, py - offset, size, size), from, to);
    if (size > 1) {
      ctx.fillStyle = wood;
      treeLine((px, py) => ctx.fillRect(px - offset, py - offset, size - 1, size - 1), from, to);
      ctx.fillStyle = palette.trunkLight;
      treeLine((px, py) => ctx.fillRect(px - offset, py - offset, 1, 1), from, to);
    }
  }
  for (const { from, bend, tip } of limbs) {
    branch(from, bend, radius);
    branch(bend, tip, Math.max(1, radius - 1));
  }
  branch(fork, upperFork, radius + 1);
  branch(upperFork, leader, radius);
  branch(leader, top, Math.max(1, radius - 1));
  // 根張りから分岐まで少しずつ絞り、明るい側に木肌を残す。
  for (let h = 0; h <= y - fork.y; h++) {
    const progress = h / (y - fork.y);
    const cx = x + Math.round((fork.x - x) * progress ** 2);
    const flare = Math.max(0, radius - h);
    const half = Math.max(1, Math.round(radius * (1 - .44 * progress))) + flare;
    ctx.fillStyle = bark;
    ctx.fillRect(cx - half, y - h, 2 * half + 1, 1);
    ctx.fillStyle = wood;
    ctx.fillRect(cx - half + 1, y - h, 2 * half - 1, 1);
    ctx.fillStyle = palette.trunk;
    ctx.fillRect(cx + 1, y - h, Math.max(1, half - 1), 1);
    if (half > 1) {
      ctx.fillStyle = progress < .7 ? light : palette.trunkLight;
      ctx.fillRect(cx - half + 1, y - h, progress < .35 ? 2 : 1, 1);
    }
  }
  if (radius > 1) {
    // 根の先をずらし、土に潜る部分に影を落とす。
    ctx.fillStyle = bark;
    ctx.fillRect(x - radius - 1, y, 2, 1);
    ctx.fillRect(x - 1, y - 1, 1, 3);
    ctx.fillRect(x, y + 1, radius, 1);
    ctx.fillRect(x + radius, y - 1, 2, 1);
    ctx.fillRect(x + radius + 1, y, radius, 1);
    ctx.fillStyle = light;
    ctx.fillRect(x, y - radius, 1, radius + 1);
  }
}

const leafTones = [[0, 1, 2, 3, 4], [0, 1, 2, 3, 5], [1, 2, 3, 4, 5]];

export function treeLeafColors({ leavesDark, leaves, leavesLight, leavesTop }) {
  return [mixColor(leavesDark, '#123b40', .6), mixColor(leavesDark, '#296857', .4),
    leaves, mixColor(leavesLight, '#bbe466', .18), mixColor(leavesTop, '#ecf676', .23),
    mixColor(leavesTop, '#fff6a1', .72)];
}

// 枝先から木陰までの明暗を保ったまま、同じ葉の色が季節とともに変わる。
const fine = ['#354a36', '#66803f', '#a9bb47', '#c9d858', '#e6f77b', '#fff8b0'];
const broad = ['#103749', '#1b635c', '#328f79', '#62be92', '#93dfa0', '#d7fdb3'];
const gold = ['#683d2a', '#aa6c2a', '#ecac32', '#ffcd56', '#ffea82', '#fff5bd'];
const red = ['#552740', '#923543', '#d44d45', '#f77354', '#ff9968', '#ffd190'];

export function orchardPalette(palette, season) {
  const tint = (green, autumn) => green.map((color, i) => mixColor(color, autumn[i], season.leafFall ** 2));
  return { base: treeLeafColors(palette), fine: tint(fine, gold), broad: tint(broad, red), foliage: season.foliage };
}

export function individualLeaves(tree, moisture, palette) {
  const water = Number.isFinite(moisture) ? moisture : .5;
  const bias = (traitValue(tree, 'leafWidth') - .5) + (water - .5) / 2;
  if (!bias) return palette.base;
  const target = bias < 0 ? palette.fine : palette.broad;
  const amount = Math.sqrt(Math.abs(bias)) * palette.foliage;
  return palette.base.map((color, i) => mixColor(color, target[i], amount));
}

export function drawFruitTree(ctx, tree, palette, trunkPalette) {
  drawWood(ctx, tree, trunkPalette);
  const colors = tree.leafScale < 1
    ? palette.map(color => mixColor(color, '#9c956c', (1 - tree.leafScale) * .45))
    : palette;
  for (const cluster of tree.clusters) drawLeaves(ctx, cluster, colors, leafTones[cluster.light]);
}
