import { flowerColorName } from '../core/color.js';
import { drawPikarin, pikarinScale } from '../rendering/pikarin.js';
import { paintMemoryLandscape } from '../rendering/memory-landscape.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, here, phases, pos } from './elements.js';
import { paintFlower } from './icons.js';

function timeOf(config, tick) {
  const { day, hour, minute, phase } = dayInfo({ tick });
  const { label, index } = seasonInfo({ tick, config });
  const clock = hour + ':' + String(minute).padStart(2, '0');
  return { date: label + ' ' + day + '日目 ' + clock, phase, index };
}

// 左は種がくっついた時、右は開花した時。空と草の色もそれぞれの時刻と季節から描く。
function illustration(actor, item, start, bloom) {
  const canvas = el('canvas');
  canvas.width = 128;
  canvas.height = 48;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  paintMemoryLandscape(ctx, 0, start);
  paintMemoryLandscape(ctx, 64, bloom);
  const age = actor.origin === 'birth' ? item.tick - actor.bornTick : undefined;
  const scale = pikarinScale(age, actor.traits.appearance.size);
  ctx.save();
  ctx.translate(32, 44);
  ctx.scale(scale, scale);
  drawPikarin(ctx, 0, 0, { hue: actor.traits.hue, appearance: actor.traits.appearance,
    facing: 'right', action: 'walk', travellingSeed: true });
  ctx.restore();
  const flower = el('canvas');
  paintFlower(flower, item.color);
  ctx.drawImage(flower, 80, 12, 32, 32);
  for (const [x, y] of [[52, 23], [54, 19], [58, 16], [63, 15], [68, 16], [72, 19], [75, 23]]) {
    ctx.fillStyle = '#976537';
    ctx.fillRect(x, y + 1, 2, 2);
    ctx.fillStyle = '#fff8ca';
    ctx.fillRect(x, y, 2, 2);
  }
  return canvas;
}

export function showSeedJourney(world, container, actor, focus) {
  const card = el('section');
  card.hidden = true;
  container.append(card);
  let previous, status;
  const refresh = () => {
    const item = actor.seedBloom;
    if (!item) return;
    if (item !== previous) {
      previous = item;
      const start = timeOf(world.config, item.tick), bloom = timeOf(world.config, item.bloomTick);
      const name = flowerColorName(item.color);
      const title = name ? name + 'の花' : '小花';
      const who = item.actorId + '号';
      const note = actor.deathTick < item.bloomTick ? who + 'が光に還ったあと、' : who + 'が運んだ種から、';
      const heading = el('div', '', 'journey-heading');
      status = el('small');
      heading.append(el('h3', 'いっしょに旅した種'), status);
      const stops = el('div', '', 'journey-stops');
      const from = el('div'), to = el('div');
      from.append(el('small', start.date), button('くっついた場所',
        () => focus(item.from, who + 'の毛に種がくっついた場所' + pos(item.from))));
      to.append(el('small', bloom.date), button('咲いた場所', () => {
        const plant = world.flowers.find(here(item));
        const changed = plant && plant.id !== item.flowerId ? '。今は別の株が育っています。' : '';
        focus(item, who + 'が運んだ種から' + title + 'が咲いた場所' + pos(item) + changed);
      }));
      stops.append(from, to);
      card.className = 'seed-journey';
      card.dataset.flower = item.flowerId;
      card.replaceChildren(heading, el('p', note + title + 'が咲いたよ。'), illustration(actor, item, start, bloom), stops);
      card.hidden = false;
    }
    const plant = world.flowers.find(here(item));
    const state = !plant ? '花の跡' : plant.id !== item.flowerId ? '今は別の株' : phases[plant.phase];
    const label = '株 ' + item.flowerId + ' · ' + state;
    if (status.textContent !== label) status.textContent = label;
  };
  refresh();
  return refresh;
}
