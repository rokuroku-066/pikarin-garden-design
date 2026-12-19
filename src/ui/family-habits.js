import { familyHabitsOf, habitStyleFor } from '../character/family-habits.js';
import { learnedMoments } from '../character/habit-moments.js';
import { learnedHabits } from '../character/personality.js';
import { FLOWER_COLORS } from '../core/color.js';
import { paintHabitMoment, paintHabitPair } from '../rendering/habit-portraits.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, pos, row } from './elements.js';

const when = tick => dayInfo({ tick }).day + '日目';
const watching = { hop: '飛び石でのジャンプ', fruit: '食事前のしぐさ', pillow: '枕のたたき方', bow: '花へのおじぎ' };
const weather = { sunny: '晴れ', cloudy: 'くもり', rain: '雨' };

function habitCard(className, kind, label, paint) {
  const card = el('section', '', className);
  card.dataset.habit = kind;
  const frames = el('div', '', 'habit-frames');
  const strip = el('canvas');
  strip.setAttribute('aria-hidden', 'true');
  paint(strip);
  frames.append(strip);
  card.append(el('strong', label), frames);
  return card;
}

function momentText(kind, item, phase) {
  if (kind === 'hop') return '最後の一歩で、からだがふわり。';
  if (kind === 'fruit') return '木の実とにらめっこ。いただきます。';
  if (kind === 'pillow') return '葉っぱの枕で、おやすみなさい。';
  const color = FLOWER_COLORS[item.color?.toLowerCase()];
  const greeting = phase === '朝' ? 'おはよう' : phase === '昼' ? 'こんにちは' : 'こんばんは';
  return (color ? color + 'の' : '') + 'お花に、' + greeting + '。';
}

function momentCard(world, actor, kind, item, focus) {
  const style = habitStyleFor(world, actor, kind);
  const card = habitCard('habit-moment', kind, style.label,
    strip => paintHabitMoment(strip, actor, kind, item, style, world.config));
  const then = { tick: item.learnedTick, config: world.config };
  const { day, phase } = dayInfo(then);
  const date = seasonInfo(then).label + ' ' + day + '日目の' + phase + ' · ' + weather[item.weather];
  const footer = el('div', '', 'moment-place');
  footer.append(el('small', date), button('覚えた場所',
    () => focus(item, actor.id + '号が' + watching[kind] + 'を覚えた場所' + pos(item))));
  card.append(el('p', momentText(kind, item, phase)), footer);
  return card;
}

// 読んでいる位置と再生中のコマを保つため、見た癖か身についた癖が増えた時だけ差し替える。
export function showFamilyHabits(world, container, actor, actions, keepsakes = false) {
  const list = el('div', '', 'habit-list');
  container.append(list);
  let previous;
  const refresh = () => {
    const family = familyHabitsOf(actor);
    const entries = Object.values(family);
    const moments = learnedMoments(actor);
    // 家系図では見守っている子とは別の子や、光に還った子の記録も開ける。
    const learned = keepsakes ? learnedHabits(world) : Object.keys(moments);
    const key = [entries.length, entries.filter(e => e.learnedTick).length, learned.length].join('/');
    if (key === previous) return;
    previous = key;
    list.replaceChildren();
    const own = learned.filter(kind => !family[kind])
      .sort((a, b) => (moments[b]?.learnedTick ?? 0) - (moments[a]?.learnedTick ?? 0));
    if (own.length || (keepsakes && !learned.length)) list.append(el('h3', '小さな癖'));
    if (keepsakes && !learned.length) list.append(el('p', '食事やお散歩を重ねるうちに、この子ならではの癖が生まれます。'));
    for (const kind of own) {
      const item = moments[kind];
      list.append(item ? momentCard(world, actor, kind, item, actions.focus)
        : el('p', habitStyleFor(world, actor, kind).label, 'habit-note'));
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
    const card = habitCard('family-habit', kind, habitStyleFor(world, actor, kind).label,
      strip => paintHabitPair(strip, parent, actor, kind, item));
    const timeline = el('div', '', 'habit-dates');
    const model = el('span', parent.id + '号のお手本');
    const copy = el('span', actor.id + '号のしぐさ');
    model.append(el('small', when(item.seenTick) + 'に見たよ'));
    copy.append(el('small', when(item.learnedTick) + 'に覚えたよ'));
    timeline.append(model, copy);
    card.append(timeline,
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
