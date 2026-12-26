import { mixColor } from '../core/color.js';
import { branchSegments } from '../simulation/tree-structure.js';
import { seasonInfo } from '../simulation/time.js';
import { hash } from '../rendering/hash.js';
import { orchardBloom } from '../rendering/orchard-bloom.js';
import { treeAppearance } from '../rendering/tree-appearance.js';
import { floret, illustrationContext, oval } from '../rendering/illustration.js';
import { button, el } from './elements.js';

// 実から発芽した木の親番号だけをたどる。食事のあとなど、系統しか残らない種は結ばない。
function parentId(tree) {
  if (tree.parents?.length === 1 && tree.parents[0] < tree.id) return tree.parents[0];
}

export function showTreeFamily(world, container, selected, open) {
  const section = el('section', '', 'tree-family');
  container.append(section);
  const title = el('div', '', 'album-heading');
  const next = button('', () => {
    const index = children.findIndex(tree => tree.id === childId);
    childId = children[(index + 1) % children.length]?.id;
    refresh();
  });
  title.append(el('strong', '果樹の親子'), next);
  const row = el('div', '', 'tree-portraits');
  section.append(title, row);
  let children = [], childId, previous, lastTick;
  const portraits = [];

  function add(tree, name) {
    if (!tree) return;
    const visit = () => {
      if (!world.trees.includes(tree) || !world.trees.includes(selected)) return refresh();
      open('inspect', { x: tree.x, y: tree.y });
    };
    const frame = tree === selected ? el('span') : button('', visit);
    const canvas = el('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    frame.append(canvas, el('span', name + ' ' + tree.id));
    row.append(frame);
    portraits.push({ canvas, tree });
  }

  function refresh() {
    if (!world.trees.includes(selected)) {
      section.hidden = true;
      return;
    }
    const parent = world.trees.find(tree => tree.id === parentId(selected));
    children = world.trees.filter(tree => parentId(tree) === selected.id).sort((a, b) => a.id - b.id);
    const child = children.find(tree => tree.id === childId) ?? children[0];
    childId = child?.id;
    section.hidden = !parent && !child;
    if (section.hidden) return;
    const key = [parent?.id, childId, ...children.map(tree => tree.id)].join('/');
    if (key !== previous) {
      previous = key;
      next.hidden = children.length < 2;
      next.textContent = '次の子へ　' + (children.indexOf(child) + 1) + '/' + children.length;
      row.replaceChildren();
      portraits.length = 0;
      add(parent, '親の木');
      add(selected, 'この木');
      add(child, '子の木');
    } else if (lastTick === world.tick) return;
    lastTick = world.tick;
    const season = seasonInfo(world);
    for (const { canvas, tree } of portraits) paintTree(canvas, tree, season);
  }
  refresh();
  return refresh;
}

function twig(ctx, color, width, [x, y], [u, v], bend = 0, sag = 0) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo((x + u) / 2 + bend, (y + v) / 2 + sag, u, v);
  ctx.stroke();
}

// 梢を原点に、房の大きさを単位にして描く。
function crown(ctx, form, leaf, seed, top) {
  const { kind, spread, drop, leafWidth, shade, light } = form;
  const rise = kind === 'birch' ? form.rise * .73 : form.rise;
  const variation = i => hash(i, 23, seed) / 4294967296;
  if (kind === 'rowan') {
    for (let i = -3; i <= 3; i++) {
      ctx.save();
      ctx.rotate(i * .57 + .3 * variation(i));
      const length = (.73 + .45 * variation(i + 7)) * (i % 2 ? rise : spread);
      twig(ctx, shade, .045, [0, 0], [0, -length]);
      for (let j = 1; j <= 4; j++) for (const side of [-1, 1]) {
        oval(ctx, j === 4 ? light : i % 2 ? shade : leaf, side * .14, -length * j / 4,
          .2, .102 * leafWidth, -side * .55);
      }
      ctx.restore();
    }
    return;
  }
  if (kind === 'yew') {
    for (let i = 0; i < (top ? 5 : 2); i++) for (const side of [-1, 1]) {
      const width = spread * ((top ? 1.3 : .8) - i * .245 + .15 * variation(i * side));
      const y = (.29 - i * .26) * rise + .14 * variation(i * side + 8);
      oval(ctx, shade, side * width * .5, y, width * .65, .26, side * .32);
      for (let j = 0; j < 7; j++) {
        const x = j * width / 6;
        oval(ctx, j % 3 ? leaf : light, side * x, y - .28 + x * .35, .27, .09 * leafWidth,
          -side * (.55 + .88 * variation(i * 7 + j)));
      }
    }
    return;
  }
  oval(ctx, shade, 0, -.42 * rise, spread * .87, .67 * rise);
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4 + variation(i + 20) * .69;
    const x = .69 * spread * Math.sin(a);
    const y = -(Math.cos(a) * .54 + .49) * rise + .16 * variation(i + 30);
    const w = .32 + .2 * variation(i);
    oval(ctx, i % 3 ? leaf : shade, x, y, w * spread, w * rise, Math.sin(a) * .36);
    for (let j = -1; j <= 1; j++) {
      oval(ctx, j === 1 ? leaf : light, x + j * w * .5, y - w * (.66 + j * .26) * rise,
        .16, .102 * leafWidth, a + j);
    }
    if (kind === 'willow') {
      const end = drop * (.45 + .8 * variation(i + 10));
      twig(ctx, shade, .045, [x, y], [x, end], x * .56);
      for (let j = 1; j <= 6; j++) {
        const t = j / 6;
        oval(ctx, j % 3 ? leaf : light, x * (1 + t * (1 - t) * 1.12), y + (end - y) * t,
          .075, .25, .32 * (j % 2 ? 1 : -1));
      }
    }
  }
}

// 共通の縮尺で枝先を斜め上から見た位置へ投影する。
function paintTree(canvas, tree, season) {
  const ctx = illustrationContext(canvas, 96, 96);
  const scale = Math.min(16, 15 * (.19 + .81 * tree.growth) * (1 + (tree.giant ?? 0)));
  const branches = branchSegments(tree);
  const form = treeAppearance(tree, season);
  const { kind, bark } = form;
  const leaf = mixColor(form.shade, form.light, .56);
  ctx.fillStyle = '#e6f3ec';
  ctx.fillRect(0, 0, 96, 96);
  oval(ctx, '#b9d390', 48, 95, 70, 18);
  oval(ctx, '#406a4c48', 48, 85, scale, scale * .26);
  ctx.save();
  ctx.translate(48, 85);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  const bend = (hash(93, 6, tree.shape) / 4294967296 - .5) * (kind === 'yew' ? .32 : 1);
  const low = kind === 'apple' || kind === 'oak';
  const height = branches[0].from.z;
  const fork = kind === 'birch' ? [0, 0] : [-.8 * bend, -height * (low ? .49 : .67)];
  const trunk = kind === 'oak' ? .42 : kind === 'rowan' ? .21 : .3;
  const tips = branches.map(({ to: { x, y, z } }) => [
    x * (kind === 'birch' ? .52 : .76) - y * .3, -z * (low ? .88 : 1.05) + .24 * y + x * bend * .38,
  ]);
  const density = tree.vitality * (kind === 'yew' ? 1 : season.foliage);
  const tuft = ([x, y], size, seed, top = false) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size * density, size * density);
    crown(ctx, form, leaf, seed, top);
    ctx.restore();
  };
  if (kind !== 'birch') {
    const arc = low ? bend : bend * .34;
    twig(ctx, bark, trunk, [0, 0], fork, arc);
    twig(ctx, '#ffeabb50', trunk * .23, [-.06, 0], [fork[0] - .06, fork[1]], arc);
  }
  if (kind !== 'willow' && branches.some(branch => branch.length > 0)) {
    const top = [-bend, -height * (low ? 1.22 : 1.39)];
    twig(ctx, bark, .16, fork, top);
    tuft(top, kind === 'apple' ? .8 : 1, tree.shape, true);
  }
  for (const { index, parent, depth, length } of branches) {
    if (!length) continue;
    const from = tips[parent] ?? fork;
    const tip = tips[index];
    if (kind === 'birch') {
      twig(ctx, '#756c61', .2 / depth, from, tip);
      twig(ctx, bark, .14 / depth, from, tip);
      if (depth === 1) {
        for (const t of [.26, .5, .68]) oval(ctx, '#756c61', t * tip[0], t * tip[1], .08, .033, -.2);
      }
    } else {
      const arch = kind === 'willow' ? -.6 : kind === 'oak' ? .42 : 0;
      twig(ctx, bark, .62 * trunk / depth, from, tip, low ? -.28 * tip[0] * length : 0, arch * length);
      if (kind === 'zelkova' && depth === 1) twig(ctx, bark, .085, from, [tip[0] * 1.58, tip[1] - .28]);
    }
  }
  const fruits = [];
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const tip = tips[i % 2];
    const x = tip[0] + (i < 2 ? -.34 : .34);
    const y = tip[1] + .62 + .34 * form.drop - .18 * (i % 2);
    twig(ctx, bark, .078, tip, [x, y]);
    fruits.push([48 + x * scale, 85 + y * scale]);
  }
  for (const { index, length, depth } of branches) {
    if (!length) continue;
    tuft(tips[index], depth === 1 ? 1 : .74 * Math.sqrt(length), tree.shape ^ (index * 11725));
  }
  ctx.restore();
  const bloom = orchardBloom(tree);
  if (bloom && bloom.progress < .52) {
    for (const { index, length } of branches) {
      if (!length) continue;
      const [x, y] = tips[index];
      for (let i = 0; i < bloom.count; i++) {
        floret(ctx, 48 + x * scale + (i - (bloom.count - 1) / 2) * 6, 85 + (y - .35 * density) * scale, bloom.color);
      }
    }
  }
  for (const [i, [x, y]] of fruits.entries()) {
    const ripe = i < Math.floor(tree.fruit);
    oval(ctx, ripe ? '#da4828' : '#93b53c', x, y, ripe ? 4 : 3);
    oval(ctx, '#fff5be', x - 1, y - 1.3, .98);
  }
}
