import { flowerColorName } from '../core/color.js';
import { button, el } from './elements.js';
import { paintBlossom } from '../rendering/wildflowers.js';

function flower(plant, label, visit) {
  const card = visit ? button('', visit) : el('span');
  if (visit) card.setAttribute('aria-label', '花粉親の株 ' + plant.id + ' を調べる');
  const color = plant.heritage?.color;
  if (color) {
    const icon = el('canvas');
    icon.setAttribute('aria-hidden', 'true');
    paintBlossom(icon, color, plant.heritage);
    card.append(icon);
  }
  const text = el('span', label + ' ' + plant.id);
  if (color) text.append(el('small', flowerColorName(color) ?? color));
  card.append(text);
  return card;
}

export function showPollen(world, container, plant, open) {
  const panel = el('section', '', 'pollen');
  container.append(panel);
  let previous, linked;
  function refresh() {
    const pollen = world.flowers.find(f => f.id === plant.id)?.pollen;
    const parent = pollen && world.flowers.find(f => f.id === pollen.id);
    if (pollen === previous && parent === linked) return;
    previous = pollen;
    linked = parent;
    panel.hidden = !pollen;
    panel.replaceChildren();
    if (!pollen) return;
    const visit = () => {
      const current = world.flowers.find(f => f.id === pollen.id);
      if (current && world.flowers.some(f => f.id === plant.id && f.pollen === pollen)) {
        open('inspect', { x: current.x, y: current.y });
      } else refresh();
    };
    const pair = el('div');
    pair.append(flower(pollen, '花粉親', parent && visit), el('span', '→'), flower(plant, '株'));
    panel.append(el('strong', pollen.manual ? '手でつけた花粉' : '蝶が届けた花粉'), pair);
  }
  panel.hidden = true;
  refresh();
  return refresh;
}
