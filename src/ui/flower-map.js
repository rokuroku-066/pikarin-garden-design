import { flowerColorName, flowerHue, petalColor } from '../core/color.js';
import { flowerMap } from '../records/flower-map.js';
import { byId, here, phases } from './elements.js';
import { paintFlower } from './icons.js';

// 同じ色でも別の株。開花株が入れ替わった時だけ帯の並びを作り直す。
function flowerPalette(select) {
  const label = byId('flower-palette');
  const slider = label.querySelector('input');
  const band = slider.parentElement;
  let signature, plants;
  const choose = () => select(plants[slider.valueAsNumber]);
  slider.oninput = choose;
  slider.onclick = () => { if (band.hasAttribute('data-empty')) choose(); };
  return ({ order, selected }) => {
    const blooms = order.filter(f => f.phase === 'bloom');
    label.hidden = blooms.length < 2;
    if (label.hidden) return;
    const key = blooms.map(f => f.id + petalColor(f)).join('/');
    if (signature !== key) {
      signature = key;
      const colors = blooms.map(plant => {
        const color = petalColor(plant);
        return { plant, color, hue: flowerHue(color) };
      });
      colors.sort((a, b) => a.hue - b.hue || a.plant.id - b.plant.id);
      plants = colors.map(item => item.plant);
      const width = 100 / colors.length;
      const stops = colors.map(({ color }, i) => color + ' ' + i * width + '% ' + (i + 1) * width + '%');
      band.style.backgroundImage = 'linear-gradient(to right,' + stops.join(',') + ')';
      band.style.setProperty('--inset', width / 2 + '%');
      slider.max = plants.length - 1;
    }
    const index = plants.findIndex(f => f.id === selected?.id);
    slider.value = Math.max(index, 0);
    band.toggleAttribute('data-empty', index < 0);
    band.style.setProperty('--mark', (index + 0.5) * 100 / plants.length + '%');
    slider.setAttribute('aria-valuetext', index < 0 ? '開花株が未選択'
      : (flowerColorName(petalColor(selected)) ?? '小花') + '　株 ' + selected.id);
  };
}

export function createFlowerMap(camera, getWorld, refresh, inspect) {
  const panel = byId('flower-map'), key = byId('flower-key');
  const prev = byId('flower-prev'), next = byId('flower-next'), visit = byId('flower-visit');
  const icon = visit.querySelector('canvas');
  const title = visit.querySelector('strong'), detail = visit.querySelector('small');
  let map;
  const palette = flowerPalette(select);

  function describe(name, note) {
    if (title.textContent !== name) title.textContent = name;
    if (detail.textContent !== note) detail.textContent = note;
  }

  // 文字が折り返す幅でも、印の上に操作ボタンを置かない。Hで隠す間は同じ視点を保つ。
  const resize = new ResizeObserver(() => {
    if (!panel.getClientRects().length) return;
    const left = key.getBoundingClientRect(), right = byId('companions').getBoundingClientRect();
    camera.mapBounds = {
      top: byId('map-layers').getBoundingClientRect().bottom + 6,
      gap: Math.max(0, innerWidth - 2 * Math.max(left.right, innerWidth - right.left) - 12),
      below: Math.max(left.bottom, right.bottom) + 6,
      bottom: panel.getBoundingClientRect().top - 8,
    };
    byId('message').style.setProperty('--above-flowers', innerHeight - camera.mapBounds.bottom + 'px');
    refresh();
  });
  for (const element of [key, panel, byId('canvas-wrap')]) resize.observe(element);

  function select(plant) {
    if (!plant) return;
    camera.flowerId = plant.id;
    refresh();
  }
  function step(direction) {
    const { order, selected } = map;
    const index = selected ? order.indexOf(selected) : direction > 0 ? -1 : 0;
    select(order[(index + direction + order.length) % order.length]);
  }
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  visit.onclick = () => { if (map.selected) inspect(map.selected); };
  byId('flower-parent').onclick = () => select(map.parent);
  byId('flower-child').onclick = () => select(map.child);

  function update() {
    panel.hidden = key.hidden = camera.layer !== 'flowers';
    if (panel.hidden) {
      map = null;
      camera.mapBounds = null;
      return;
    }
    map = flowerMap(getWorld(), camera.flowerId, camera.actorId);
    palette(map);
    const { selected, visitor, order, parent, child } = map;
    const carrier = selected?.journey?.actorId;
    if (selected) camera.flowerId = selected.id;
    panel.dataset.flower = selected?.id ?? '';
    byId('flower-count').textContent = '開花 ' + map.blooming + '株　旅した種から ' + map.carried + '株';
    byId('flower-carrier').textContent = carrier ? '金色は' + carrier + '号の種 ' + map.sameCarrier + '株　✦ 毛についた場所'
      : '緑の印は開花していない株';
    byId('flower-parent').hidden = !parent;
    byId('flower-child').hidden = !child;
    if (parent) byId('flower-parent').textContent = '親株 ' + parent.id;
    if (child) byId('flower-child').textContent = '子株 ' + child.id;
    prev.disabled = next.disabled = !order.length || (order.length === 1 && Boolean(selected));
    visit.disabled = !selected;
    icon.hidden = selected?.phase !== 'bloom';
    if (!selected) {
      return order.length ? describe('この株は地図を離れました', 'ほかの株を選んでね')
        : describe('今は印のつく株がありません', '次の芽吹きや開花を待ってね');
    }
    const color = petalColor(selected);
    if (!icon.hidden && icon.dataset.color !== color) {
      paintFlower(icon, color);
      icon.dataset.color = color;
    }
    const name = flowerColorName(color);
    const bloom = name ? name + 'の花' : '小花';
    const generation = selected.heritage ? '　第' + selected.heritage.generation + '世代' : '';
    const note = visitor ? '　' + visitor.actorId + '号が' + visitor.visits + '回眺めた' : generation;
    describe(carrier ? carrier + '号の種' + (icon.hidden ? ' · ' + phases[selected.phase] : 'から' + bloom) : bloom,
      '株 ' + selected.id + note);
  }
  return { update, tap(point) { if (point) select(map.order.find(here(point))); } };
}
