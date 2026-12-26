import { mixColor } from '../core/color.js';
import { branchSegments } from '../simulation/tree-structure.js';
import { seasonInfo } from '../simulation/time.js';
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

// 共通の縮尺で枝先を斜め上から見た位置へ投影する。
function paintTree(canvas, tree, season) {
  const ctx = illustrationContext(canvas, 96, 96);
  const scale = Math.min(17, 16 * (.19 + .81 * tree.growth) * (1 + (tree.giant ?? 0)));
  const project = ({ x, y, z }) => [48 + scale * (x * .83 - y * .38), 85 - scale * (z - .24 * y)];
  const branches = branchSegments(tree);
  const bloom = orchardBloom(tree);
  const form = treeAppearance(tree, season);
  const leaf = mixColor(form.shade, form.light, .56);
  ctx.fillStyle = '#e6f3ec';
  ctx.fillRect(0, 0, 96, 96);
  oval(ctx, '#b9d390', 48, 95, 70, 18);
  oval(ctx, '#406a4c48', 48, 85, scale, scale * .26);
  ctx.strokeStyle = form.bark;
  ctx.lineCap = 'round';
  const branch = (from, to, width) => {
    ctx.lineWidth = scale * width;
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.stroke();
  };
  const fork = project({ x: 0, y: 0, z: branches[0].from.z * .68 });
  branch([48, 85], fork, .32);
  for (const { from, to, depth } of branches) branch(depth === 1 ? fork : project(from), project(to), .2 / depth);
  const fruits = [];
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const tip = project(branches[i % 2].to);
    const x = tip[0] + (i < 2 ? -1 : 1) * scale * .34;
    const y = tip[1] + scale * (.62 + .34 * form.drop - .18 * (i % 2));
    branch(tip, [x, y], .078);
    fruits.push([x, y]);
  }
  for (const { to, length, depth } of branches) {
    if (!length) continue;
    const [x, y] = project(to);
    const r = scale * tree.vitality * season.foliage * (depth === 1 ? 1 : .74 * Math.sqrt(length));
    const width = r * (form.spread + .2), height = r * (.36 + .56 * form.rise);
    const top = y - height * .63;
    oval(ctx, form.shade, x, top + .18 * r, width, height);
    for (const side of [-1, 1]) {
      oval(ctx, leaf, x + side * width * .56, top + r * .42 * form.drop, width * .55,
        height * .68 + r * form.drop * .55, -side * .24 * form.drop);
    }
    const peak = x + (48 - x) * .42 * r / scale;
    oval(ctx, leaf, peak, top - height * .28, width * .78, height * .89);
    oval(ctx, form.light, peak - width * .14, top - height * .73, width * .56, height * .4, -.16);
    if (bloom && bloom.progress < .52) {
      for (let i = 0; i < bloom.count; i++) floret(ctx, x + (i - (bloom.count - 1) / 2) * 6, top, bloom.color);
    }
  }
  for (const [i, [x, y]] of fruits.entries()) {
    const ripe = i < Math.floor(tree.fruit);
    oval(ctx, ripe ? '#da4828' : '#93b53c', x, y, ripe ? 4 : 3);
    oval(ctx, '#fff5be', x - 1, y - 1.3, .98);
  }
}
