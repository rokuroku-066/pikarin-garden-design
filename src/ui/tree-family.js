import { paintTreePortraits } from '../rendering/renderer.js';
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
    canvas.width = canvas.height = 96;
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
    paintTreePortraits(world, portraits);
  }
  refresh();
  return refresh;
}
