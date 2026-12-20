import { flowerColorName } from '../core/color.js';
import { favoriteFlower } from '../character/flower-memory.js';
import { relation, flowerVisitors } from '../records/kin.js';
import { paintMemoryLandscape } from '../rendering/memory-landscape.js';
import { drawPikarin, pikarinScale } from '../rendering/pikarin.js';
import { actorName } from '../simulation/actors.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, here, pos, row } from './elements.js';
import { paintFlower } from './icons.js';

// 花色と行き先は眺めた当時の記録を使う。同じ場所に別の株が育つこともある。
export function flowerMemory(world, actor, visit, focus) {
  const date = tick => seasonInfo({ tick, config: world.config }).label + ' ' + dayInfo({ tick }).day + '日目';
  const first = date(visit.firstTick), last = date(visit.lastTick);
  const plant = world.flowers.find(here(visit));
  const place = !plant ? '咲いていた場所' : plant.id === visit.id ? '花の場所' : '今は別の株';
  const name = flowerColorName(visit.color);
  const title = name ? name + 'の花' : '小花';
  const card = button('', () => {
    const note = actorName(actor.id) + 'が' + title + 'を眺めた場所' + pos(visit);
    const current = world.flowers.find(here(visit));
    focus(visit, current && current.id !== visit.id ? note + '。今は別の株が育っています。' : note);
  }, 'flower-memory');
  card.dataset.flower = visit.id;
  const icon = el('canvas');
  paintFlower(icon, visit.color);
  icon.setAttribute('aria-hidden', 'true');
  const text = el('span');
  text.append(el('strong', title + '　' + visit.visits + '回'),
    el('small', first === last ? first : first + ' → ' + last),
    el('small', place + pos(visit)));
  card.append(icon, text, el('span', '訪ねる', 'visit-flower'));
  return card;
}

export function flowerPortrait(config, actor, visit, last, left) {
  const then = { config, tick: last ? visit.lastTick : visit.firstTick };
  const { phase, day } = dayInfo(then);
  const season = seasonInfo(then);
  const canvas = el('canvas');
  canvas.width = 64;
  canvas.height = 48;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const foot = left ? 22 : 42;
  paintMemoryLandscape(ctx, 0, { phase, index: season.index }, foot);
  const age = actor.origin === 'birth' ? then.tick - actor.bornTick : undefined;
  const scale = pikarinScale(age, actor.traits.appearance.size);
  ctx.save();
  ctx.translate(foot, 44);
  ctx.scale(scale, scale);
  drawPikarin(ctx, 0, 0, { hue: actor.traits.hue, appearance: actor.traits.appearance,
    facing: left ? 'right' : 'left' });
  ctx.restore();
  const flower = el('canvas');
  paintFlower(flower, visit.color);
  ctx.drawImage(flower, left ? 42 : 6, 28);
  const frame = el('div');
  frame.append(canvas, el('strong', actor.id + '号 · ' + visit.visits + '回'),
    el('small', season.label + ' ' + day + '日目の' + phase));
  return frame;
}

export function showFlowerAlbum(world, card, actor, { open, focus }) {
  const favorite = el('section', '', 'favorite-flower');
  const album = el('section', '', 'flower-album');
  const pair = el('div', '', 'flower-pair');
  const heading = el('div', '', 'album-heading');
  const range = el('small');
  heading.append(el('h3', '同じ花を眺めた日'), range);
  const first = button('最初の記録', () => paint(index, false));
  const last = button('最後の記録', () => paint(index, true));
  const dates = row(first, last);
  const back = button('‹ 前へ', () => paint(index - 1));
  const next = button('次へ ›', () => paint(index + 1));
  const link = button('', () => open('memories', { kin: visitors[index].actor.id }));
  pair.setAttribute('aria-live', 'polite');
  album.append(heading, dates, pair, row(back, link, next));
  card.append(favorite, album);
  let previous, flower, plantId, visitors = [], index = 0, latest = false;

  function paint(offset, end = latest) {
    index = offset;
    const other = visitors[index];
    album.hidden = !other;
    if (!other) {
      pair.replaceChildren();
      return;
    }
    dates.hidden = flower.visits === 1 && other.visit.visits === 1;
    latest = end && !dates.hidden;
    first.setAttribute('aria-pressed', String(!latest));
    last.setAttribute('aria-pressed', String(latest));
    pair.replaceChildren(flowerPortrait(world.config, actor, flower, latest, true),
      flowerPortrait(world.config, other.actor, other.visit, latest, false));
    const kin = relation(actor, other.actor);
    link.textContent = other.actor.id + '号の家系図' + (kin ? '（' + kin + '）' : '');
    range.textContent = '仲間 ' + (index + 1) + ' / ' + visitors.length;
    back.hidden = next.hidden = visitors.length === 1;
    back.disabled = !index;
    next.disabled = index === visitors.length - 1;
  }

  function refresh() {
    const current = favoriteFlower(actor);
    const plant = current && world.flowers.find(here(current));
    if (flower !== current || plantId !== plant?.id) {
      favorite.hidden = !current;
      if (current) favorite.replaceChildren(el('h3', 'お気に入りの一輪'), flowerMemory(world, actor, current, focus));
      else favorite.replaceChildren();
      plantId = plant?.id;
    }
    // 訪問や世代交代がなければ過去の仲間を検索し直さない。
    const key = [world.population.history.length,
      ...world.characters.map(a => a.personality.flowerVisits?.at(-1)?.lastTick)].join('/');
    if (key === previous && current === flower) return;
    previous = key;
    const matches = current ? flowerVisitors(world, actor.id, current) : [];
    if (current === flower && matches.length === visitors.length
      && matches.every((other, i) => other.visit === visitors[i].visit)) return;
    const same = current?.id === flower?.id;
    const selected = same ? visitors[index]?.actor.id : null;
    flower = current;
    visitors = matches;
    paint(Math.max(0, visitors.findIndex(other => other.actor.id === selected)), same && latest);
  }
  refresh();
  return refresh;
}
