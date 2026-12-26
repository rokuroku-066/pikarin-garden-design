import { branchSegments } from '../simulation/tree-structure.js';
import { seasonInfo } from '../simulation/time.js';
import { orchardBloom } from '../rendering/orchard-bloom.js';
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
  const scale = Math.min(22, 18 * (.19 + .81 * tree.growth) * (1 + (tree.giant ?? 0)));
  const project = ({ x, y, z }) => [48 + scale * (x * .83 - y * .38), 85 - scale * (z - .24 * y)];
  const branches = branchSegments(tree);
  const bloom = orchardBloom(tree);
  ctx.fillStyle = '#e6f3ec';
  ctx.fillRect(0, 0, 96, 96);
  oval(ctx, '#b9d390', 48, 95, 70, 18);
  oval(ctx, '#406a4c48', 48, 85, scale, scale * .26);
  ctx.strokeStyle = '#92623e';
  ctx.lineCap = 'round';
  const branch = (from, to, width) => {
    ctx.lineWidth = scale * width;
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.stroke();
  };
  branch([48, 85], project(branches[0].from), .32);
  for (const { from, to, depth } of branches) branch(project(from), project(to), .2 / depth);
  const leaf = ['#88ad46', '#529046', '#d78831', '#969051'][season.index];
  for (const { to, length, depth } of branches) {
    if (!length) continue;
    const [x, y] = project(to);
    const r = scale * tree.vitality * season.foliage / Math.sqrt(depth);
    oval(ctx, '#43653c', x, y, r * .85, r * .8);
    oval(ctx, leaf, x, y - .16 * r, r * .85, r * .75);
    if (bloom && bloom.progress < .52) {
      for (let i = 0; i < bloom.count; i++) floret(ctx, x + (i - 1) * 6, y - 4, bloom.color);
    }
  }
  for (let i = 0; i < Math.ceil(tree.fruit); i++) {
    const [x, y] = project(branches[i % 2].to);
    oval(ctx, i < Math.floor(tree.fruit) ? '#ec633a' : '#bacb51',
      x + (Math.floor(i / 2) - .5) * 10, y + 7, 4, 4.6);
  }
}
