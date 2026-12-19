import { familyHabitsOf, habitStyleFor } from '../character/family-habits.js';
import { learnedHabits } from '../character/personality.js';
import { paintHabitPair } from '../rendering/habit-portraits.js';
import { dayInfo } from '../simulation/time.js';
import { button, el, row } from './elements.js';

const when = tick => dayInfo({ tick }).day + '日目';
const watching = { hop: '飛び石でのジャンプ', fruit: '食事前のしぐさ', pillow: '枕のたたき方', bow: '花へのおじぎ' };

// 読んでいる位置と再生中のコマを保つため、見た癖か身についた癖が増えた時だけ差し替える。
export function showFamilyHabits(world, container, actor, actions, keepsakes = false) {
  const list = el('div', '', 'habit-list');
  container.append(list);
  let previous;
  const refresh = () => {
    const entries = Object.values(familyHabitsOf(actor));
    const learned = keepsakes ? learnedHabits(world) : [];
    const key = [entries.length, entries.filter(e => e.learnedTick).length, learned.length].join('/');
    if (key === previous) return;
    previous = key;
    list.replaceChildren();
    if (keepsakes) {
      const own = learned.filter(kind => !familyHabitsOf(actor)[kind]);
      if (!learned.length || own.length) list.append(el('h3', '小さな癖'));
      if (!learned.length) list.append(el('p', '食事やお散歩を重ねるうちに、この子ならではの癖が生まれます。'));
      for (const kind of own) list.append(el('p', habitStyleFor(world, actor, kind).label, 'habit-note'));
    }
    fillHabits(world, list, actor, actions, keepsakes);
    list.hidden = !list.childElementCount;
  };
  refresh();
  if (!actor.cause) return refresh;
}

function fillHabits(world, content, actor, { open, focus }, showPending) {
  const entries = Object.entries(familyHabitsOf(actor));
  const learned = entries.filter(([, item]) => item.learnedTick).sort((a, b) => b[1].learnedTick - a[1].learnedTick);
  if (learned.length) content.append(el('h3', 'おそろいのしぐさ'));
  for (const [kind, item] of learned) {
    const parent = world.characters.find(a => a.id === item.parentId)
      ?? world.population.history.find(a => a.id === item.parentId);
    const card = el('section', '', 'family-habit');
    card.dataset.habit = kind;
    const frames = el('div', '', 'habit-frames');
    const strip = el('canvas');
    strip.setAttribute('aria-hidden', 'true');
    paintHabitPair(strip, parent, actor, kind, item);
    frames.append(strip);
    const timeline = el('div', '', 'habit-dates');
    const model = el('span', parent.id + '号のお手本');
    const copy = el('span', actor.id + '号のしぐさ');
    model.append(el('small', when(item.seenTick) + 'に見たよ'));
    copy.append(el('small', when(item.learnedTick) + 'に覚えたよ'));
    timeline.append(model, copy);
    card.append(el('strong', habitStyleFor(world, actor, kind).label), frames, timeline,
      row(button(parent.id + '号の家系図', () => open('memories', { kin: parent.id })),
        button('見かけた場所', () => focus(item, actor.id + '号が' + parent.id + '号の' + watching[kind] + 'を見た場所'))));
    content.append(card);
  }
  if (!showPending) return;
  const pending = entries.filter(([, item]) => !item.learnedTick);
  if (!pending.length) return;
  content.append(el('h3', '見かけたしぐさ'));
  for (const [kind, item] of pending) {
    content.append(el('p', when(item.seenTick) + 'に' + item.parentId + '号の' + watching[kind] + 'を見たよ。'));
  }
}
