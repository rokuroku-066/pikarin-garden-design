import { TICKS_PER_DAY } from '../core/config.js';
import { familyFigures, paintFamilyHeight } from '../rendering/family-height.js';
import { GROWTH_TICKS } from '../rendering/pikarin.js';
import { button, el } from './elements.js';

// 日齢欄と同じ0.1日ずつ比べる。端数のある最後の目盛りだけ実際の大きさで描く。
const step = TICKS_PER_DAY / 10;

function comparison([left, child, right]) {
  const same = [left, right].filter(parent => parent.height === child.height);
  if (same.length === 2) return '親子でおそろいの背丈';
  if (same.length) return same[0].actor.id + '号と同じ背丈';
  if (child.height < Math.min(left.height, right.height)) return 'ふたりより小さいね';
  if (child.height > Math.max(left.height, right.height)) return 'ふたりを追いこしたよ';
  return (left.height < right.height ? left : right).actor.id + '号を追いこしたよ';
}

export function showFamilyHeight(world, card, child, parents) {
  if (child.origin !== 'birth' || parents.length !== 2 || !parents.every(Boolean)) return;
  const section = el('section', '', 'family-height');
  const heading = el('div', '', 'album-heading');
  const age = el('small');
  heading.append(el('h3', '親子の背くらべ'), age);
  const canvas = el('canvas');
  canvas.width = 144;
  canvas.height = 59;
  canvas.setAttribute('aria-hidden', 'true');
  const names = el('div', '', 'height-names');
  for (const person of [parents[0], child, parents[1]]) {
    names.append(el(person === child ? 'strong' : 'span', person.id + '号'));
  }
  const note = el('p');
  const controls = el('div', '', 'height-controls');
  const slider = el('input');
  slider.type = 'range';
  slider.min = 0;
  slider.value = 0;
  slider.setAttribute('aria-label', child.id + '号の背くらべの日齢');
  slider.oninput = () => paint(slider.valueAsNumber);
  const first = button('誕生', () => paint(0));
  const last = button('', () => paint(Number(slider.max)));
  controls.append(first, slider, last);
  section.append(heading, canvas, names, note, controls);
  card.append(section);
  let end;

  function paint(value) {
    slider.value = value;
    const ticks = Math.min(end, value * step);
    const figures = familyFigures(child, parents, ticks);
    const label = ticks && ticks < step ? '0.1日齢未満' : Math.floor(ticks / step) / 10 + '日齢';
    const caption = comparison(figures);
    const title = child.id + '号 · ' + label;
    if (age.textContent !== title) age.textContent = title;
    if (note.textContent !== caption) note.textContent = caption;
    slider.setAttribute('aria-valuetext', label + '、' + caption);
    paintFamilyHeight(canvas, world.config, figures);
  }

  function refresh() {
    const limit = Math.min(child.ageTicks, GROWTH_TICKS);
    if (end === limit) return;
    const follow = end > 0 && slider.value === slider.max;
    const initial = end === undefined;
    end = limit;
    if (initial || Math.ceil(end / step) !== Number(slider.max)) {
      controls.hidden = !end;
      slider.max = Math.ceil(end / step);
    }
    if (initial || end === GROWTH_TICKS) {
      last.textContent = end === GROWTH_TICKS ? '成体' : child.cause ? '最後' : 'いま';
    }
    if (initial || follow) paint(follow ? Number(slider.max) : 0);
  }
  refresh();
  return refresh;
}
