import { FLOWER_COLORS, petalColor } from '../core/color.js';
import { flowerMap } from '../records/flower-map.js';
import { byId, here, phases } from './elements.js';
import { paintFlower } from './icons.js';

export function createFlowerMap(camera, getWorld, refresh, inspect) {
  const panel = byId('flower-map'), key = byId('flower-key');
  const prev = byId('flower-prev'), next = byId('flower-next'), visit = byId('flower-visit');
  const icon = visit.querySelector('canvas');
  const title = visit.querySelector('strong'), detail = visit.querySelector('small');
  let map;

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
    const name = FLOWER_COLORS[color.toLowerCase()];
    const bloom = name ? name + 'の花' : '小花';
    const generation = selected.heritage ? '　第' + selected.heritage.generation + '世代' : '';
    const note = visitor ? '　' + visitor.actorId + '号が' + visitor.visits + '回眺めた' : generation;
    describe(carrier ? carrier + '号の種' + (icon.hidden ? ' · ' + phases[selected.phase] : 'から' + bloom) : bloom,
      '株 ' + selected.id + note);
  }
  return { update, tap(point) { if (point) select(map.order.find(here(point))); } };
}
