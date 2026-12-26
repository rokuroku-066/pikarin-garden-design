import { flowerColorName } from '../core/color.js';
import { drawPortrait, portraitScale } from '../rendering/pikarin.js';
import { illustrationContext } from '../rendering/illustration.js';
import { paintMemoryLandscape } from '../rendering/memory-landscape.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';
import { button, el, here, phases, pos } from './elements.js';
import { paintBlossom } from '../rendering/wildflowers.js';

function timeOf(config, tick) {
  const { day, hour, minute, phase } = dayInfo({ tick });
  const { label, index } = seasonInfo({ tick, config });
  const clock = hour + ':' + String(minute).padStart(2, '0');
  return { date: label + ' ' + day + '日目 ' + clock, phase, index };
}

// 左は種がくっついた時、右は開花した時。空と草の色もそれぞれの時刻と季節から描く。
function illustration(actor, item, start, bloom) {
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = illustrationContext(canvas, 128, 48);
  paintMemoryLandscape(ctx, 0, start);
  paintMemoryLandscape(ctx, 64, bloom);
  drawPortrait(ctx, actor.traits, 32, 44, portraitScale(actor, item.tick), { facing: 'right', seed: true });
  const flower = el('canvas');
  paintBlossom(flower, item.color);
  ctx.drawImage(flower, 80, 12, 32, 32);
  ctx.beginPath();
  ctx.moveTo(52, 23);
  ctx.quadraticCurveTo(64, 7, 76, 23);
  ctx.strokeStyle = '#916443';
  ctx.lineCap = 'round';
  ctx.setLineDash([.2, 4.2]);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = '#fff8ca';
  ctx.lineWidth = 2;
  ctx.stroke();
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
