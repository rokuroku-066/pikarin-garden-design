import { friendsOf, garlandSize, minutesTogether } from '../records/friendships.js';
import { friendshipColors, paintFriendship } from '../rendering/friendship.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, row } from './elements.js';

function bond(actor, pair) {
  if (pair.mutual) return 'おたがいに仲良し';
  if (pair.chosen) return actor.id + '号の仲良しは' + pair.actor.id + '号';
  if (pair.chooses) return pair.actor.id + '号の仲良しは' + actor.id + '号';
  return pair.together ? '同じ群れの仲間' : '今は別の群れ';
}

function duration(minutes) {
  const hours = Math.floor(minutes / 60);
  return (hours ? hours + '時間' : '') + (minutes % 60 ? minutes % 60 + '分' : '');
}

export function showFriendships(world, content, selectActor) {
  const { actor } = world;
  if (world.simulationVersion < 57 || !actor) return;
  const card = el('section', '', 'friendship');
  const picture = el('canvas'), frame = el('div'), note = el('small'), info = el('div');
  picture.setAttribute('role', 'img');
  picture.title = '今のお気に入りの花色で最大15輪。好きな花がない子の分は白い花';
  frame.append(picture, note);
  const names = el('h3'), label = el('strong'), time = el('small'), date = el('small');
  names.setAttribute('aria-live', 'polite');
  info.append(names, label, el('small', 'そばにいた時間'), time, date);
  const previous = button('‹ 前へ', () => move(-1), 'friend-prev');
  const next = button('次へ ›', () => move(1), 'friend-next');
  const visit = button('', () => selectActor(pairs[index].actor.id), 'friend-visit');
  const range = el('small');
  card.append(frame, info, row(previous, range, visit, next));
  content.append(card);
  let pairs, index, pinned, drawn;

  function move(step) {
    pinned = pairs[(index + step + pairs.length) % pairs.length].actor.id;
    refresh();
  }

  function refresh() {
    pairs = friendsOf(world, actor);
    card.hidden = !pairs.length;
    if (card.hidden) return;
    // 最初は仲良しの交代を追う。手動でめくったら順位が入れ替わっても相手を保つ。
    index = Math.max(0, pairs.findIndex(item => item.actor.id === pinned));
    const pair = pairs[index], other = pair.actor;
    const title = bond(actor, pair);
    const colors = friendshipColors(actor, pair);
    const key = [other.id, pair.seen, pair.times, title, index, pairs.length, ...colors].join('/');
    if (key === drawn) return;
    drawn = key;
    const then = { tick: pair.seen, config: world.config };
    const { day, phase } = dayInfo(then), season = seasonInfo(then);
    const minutes = minutesTogether(pair.times);
    const flowers = garlandSize(pair.times);
    paintFriendship(picture, actor, pair, { phase, index: season.index }, flowers, colors);
    picture.setAttribute('aria-label', 'ふたりの花飾り　' + flowers + '輪');
    note.textContent = flowers === 15 ? '花飾りが満開' : '約3時間で一輪ずつ';
    names.textContent = actor.id + '号と' + other.id + '号';
    label.textContent = title;
    time.textContent = '約' + duration(minutes);
    date.textContent = '直近　' + season.label + day + '日目の' + phase;
    previous.hidden = range.hidden = next.hidden = pairs.length === 1;
    visit.textContent = other.id + '号を見る';
    range.textContent = index + 1 + ' / ' + pairs.length;
  }
  return refresh;
}
