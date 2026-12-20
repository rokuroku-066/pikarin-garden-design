import { FLOWER_COLORS, mixColor } from '../core/color.js';
import { drawPikarin, pikarinScale } from '../rendering/pikarin.js';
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
  for (const [x, { phase, index }] of [[0, start], [64, bloom]]) {
    const sky = { 朝: '#b1dfdf', 昼: '#9edaf2', 夕方: '#f4ac92', 夜: '#414e79' }[phase];
    const grass = ['#bdde8a', '#94cf7a', '#e8c275', '#b6cbae'][index];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = mixColor(sky, phase === '夜' ? '#bd9ab7' : '#fff3bc', i / 5);
      ctx.fillRect(x, i * 9, 64, 9);
    }
    ctx.fillStyle = mixColor(grass, sky, phase === '夜' ? 0.68 : 0.08);
    ctx.fillRect(x, 35, 64, 13);
    ctx.fillStyle = mixColor(grass, '#274840', phase === '夜' ? 0.7 : 0.34);
    ctx.fillRect(x + 17, 42, 30, 3);
    for (const [dx, y] of [[4, 40], [13, 46], [50, 37], [56, 44]]) {
      ctx.fillRect(x + dx, y, 4, 1);
      ctx.fillRect(x + dx + 1, y - 2, 1, 2);
    }
    ctx.fillStyle = '#fffcec';
    for (const [dx, y] of [[7, 9], [54, 5]]) {
      ctx.fillRect(x + dx - 1, y, 3, 1);
      ctx.fillRect(x + dx, y - 1, 1, 3);
    }
  }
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
      const name = FLOWER_COLORS[item.color.toLowerCase()];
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
