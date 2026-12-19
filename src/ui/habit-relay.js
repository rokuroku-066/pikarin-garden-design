import { familyHabitsOf, habitStyleFor } from '../character/family-habits.js';
import { habitMomentsOf } from '../character/habit-moments.js';
import { habitRelays } from '../records/habit-relay.js';
import { paintHabitMoment } from '../rendering/habit-portraits.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, row } from './elements.js';

const labels = { hop: 'ひと跳び', fruit: '木の実', pillow: '枕', bow: 'おじぎ' };
const visible = 3;

function snapshot(world, actor, kind, id, open) {
  const item = habitMomentsOf(actor)[kind];
  const then = { tick: item.learnedTick, config: world.config };
  const date = seasonInfo(then).label + ' ' + dayInfo(then).day + '日目';
  const card = button('', () => open('memories', { kin: actor.id }));
  card.setAttribute('aria-label', actor.id + '号の家系図を開く。覚えたのは' + date);
  if (actor.id === id) card.setAttribute('aria-current', 'true');
  const picture = el('span', '', 'relay-picture');
  const frames = el('span', '', 'habit-frames');
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  paintHabitMoment(canvas, actor, kind, item, habitStyleFor(world, actor, kind), world.config);
  frames.append(canvas);
  picture.append(frames);
  card.append(picture, el('strong', actor.id + '号'), el('small', date));
  return card;
}

export function showHabitRelay(world, container, id, open) {
  const section = el('section', '', 'habit-relay');
  const family = el('small');
  const choices = row();
  const title = el('p');
  const pictures = el('div', '', 'relay-pictures');
  const back = button('‹ 前へ', () => paint(start - 1));
  const next = button('次へ ›', () => paint(start + 1));
  const range = el('small');
  range.setAttribute('aria-live', 'polite');
  const pages = row(back, range, next);
  const heading = el('div', '', 'relay-heading');
  heading.append(el('h3', 'しぐさが伝わった日'), family);
  section.append(heading, choices, title, pictures, pages);
  container.append(section);
  let previous, shown, active, start;

  function paint(offset) {
    const { kind, line } = active;
    start = Math.max(0, Math.min(offset, line.length - visible));
    pictures.replaceChildren(...line.slice(start, start + visible).map(a => snapshot(world, a, kind, id, open)));
    pages.hidden = line.length <= visible;
    back.disabled = !start;
    next.disabled = start + visible >= line.length;
    range.textContent = (start + 1) + '〜' + (start + visible) + ' / ' + line.length + '匹';
  }

  function select(relay) {
    active = relay;
    family.textContent = relay.line[0].id + '号から' + relay.line.at(-1).id + '号へ';
    for (const tab of choices.children) tab.setAttribute('aria-pressed', String(tab.dataset.kind === relay.kind));
    title.textContent = habitStyleFor(world, relay.line[0], relay.kind).label;
    paint(relay.line.findIndex(actor => actor.id === id) - 1);
  }

  // 新たに習得した子や光に還った子がいるときだけ、過去の記録も合わせて調べ直す。
  const refresh = () => {
    let count = 0;
    for (const actor of world.characters) {
      for (const entry of Object.values(familyHabitsOf(actor))) if (entry.learnedTick) count++;
    }
    const key = world.population.history.length + '/' + count;
    if (key === previous) return;
    previous = key;
    const relays = habitRelays(world, id);
    // 無関係な子の習得や世代交代ではページや再生中のコマを保つ。
    const routes = relays.map(r => [r.kind, r.line.at(-1).id].join(':')).join('/');
    if (routes === shown) return;
    shown = routes;
    section.hidden = !relays.length;
    if (!relays.length) return;
    choices.replaceChildren();
    for (const relay of relays) {
      const tab = button(labels[relay.kind], () => select(relay));
      tab.dataset.kind = relay.kind;
      choices.append(tab);
    }
    choices.hidden = relays.length < 2;
    select(relays.find(r => r.kind === active?.kind) ?? relays[0]);
  };
  refresh();
  return refresh;
}
