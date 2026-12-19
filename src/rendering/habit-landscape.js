import { mixColor } from '../core/color.js';
import { dayInfo, seasonInfo } from '../simulation/time.js';

// 習得時の季節・空・天気で描く小さな挿絵。今そこに生えている草木は参照しない。
export function paintHabitLandscape(ctx, config, item, kind, frame) {
  const then = { config, tick: item.learnedTick };
  const { phase } = dayInfo(then);
  const { index } = seasonInfo(then);
  const night = phase === '夜';
  const rain = item.weather === 'rain';
  const clear = item.weather === 'sunny';
  const sky = { 朝: '#aee0de', 昼: '#94d9ed', 夕方: '#f8af94', 夜: '#3f4c79' }[phase];
  const mist = clear ? 0 : rain ? 0.72 : 0.42;
  const blue = mixColor(sky, night ? '#384663' : '#89a9bb', mist);
  const leaf = ['#8ac270', '#65b578', '#d89b58', '#81aba1'][index];
  const grass = ['#badd8a', '#92cb77', '#e0bf76', '#b4c7a4'][index];
  const shade = color => mixColor(color, '#33496a', night ? 0.62 : rain ? 0.28 : 0.05);
  const rect = (color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const clump = (color, x, y, size) => {
    rect(color, x - size, y - size + 3, size * 2, size);
    rect(color, x - size + 2, y - size + 1, size * 2 - 4, 2);
    rect(color, x - size + 4, y - size, size * 2 - 8, 1);
  };
  rect(blue, 0, 0, 112, 52);
  const horizon = night ? '#947da2' : phase === '夕方' ? '#ffd2a6' : '#fff6bd';
  for (let i = 1; i <= 3; i++) rect(mixColor(blue, horizon, i / 6), 0, 6 + i * 6, 112, 8);
  if (clear) {
    const x = phase === '朝' ? 21 : 88;
    const y = phase === '夕方' ? 17 : 10;
    rect('#fff5b8', x - 4, y - 3, 9, 7);
    rect('#fff5b8', x - 3, y - 4, 7, 9);
    if (night) rect(blue, x - 1, y - 5, 6, 7);
  }
  if (night && !rain) {
    for (const [x, y] of [[9, 6], [21, 16], [33, 4], [79, 19], [102, 11]]) {
      rect('#fff4c7', x - 1, y, 3, 1);
      rect('#fff4c7', x, y - 1, 1, 3);
    }
  }
  const cloud = mixColor(blue, '#fffdf0', night ? 0.13 : rain ? 0.36 : 0.82);
  for (const [x, y] of clear ? [[9, 13], [93, 17]] : [[7, 8], [23, 16], [88, 10], [105, 5]]) {
    rect(cloud, x - 10, y, 21, 2);
    rect(cloud, x - 5, y - 2, 10, 2);
    rect(cloud, x - 2, y - 3, 5, 1);
  }
  for (const x of [4, 23, 38, 65, 85, 102]) {
    clump(mixColor(shade(leaf), blue, 0.5), x, 35, 9 + x % 5);
  }
  const dark = mixColor(shade(leaf), '#244838', 0.4);
  rect(dark, 0, 32, 112, 20);
  rect(shade(grass), 0, 35, 112, 17);
  for (const [x, y, size] of [[5, 29, 11], [20, 32, 6], [101, 28, 10], [112, 31, 8]]) {
    rect(shade(leaf), x - 5, y + 8, 11, 2);
    rect(shade('#785437'), x - 1, y, 3, 9);
    rect(shade('#bf8d52'), x - 1, y + 3, 1, 5);
    clump(dark, x, y, size);
    clump(shade(leaf), x - 1, y - 2, size - 2);
    if (size >= 10) {
      clump(dark, x + 4, y - 3, 6);
      clump(shade(leaf), x + 3, y - 4, 6);
      clump(shade(leaf), x - 2, y - 8, 6);
      rect(shade(grass), x - 5, y - 12, 5, 2);
      rect(shade(grass), x + 2, y - 8, 3, 1);
      rect(shade(grass), x - 6, y - 6, 2, 2);
    } else rect(shade(grass), x - 2, y - 5, 3, 1);
  }
  for (const x of [1, 12, 28, 83, 94, 106]) {
    const y = 40 + (x * 3 % 10);
    rect(dark, x, y, 4, 1);
    rect(dark, x + 1, y - 2, 1, 2);
    rect(shade(leaf), x + 3, y - 1, 1, 1);
  }
  if (rain) {
    for (let i = 0; i < 24; i++) {
      const x = (i * 19 + 5) % 112;
      const y = (i * 17 + frame * 4) % 48;
      rect(night ? '#9aafcf' : '#d5e7ee', x, y, 1, 3);
    }
  }
  rect(shade(leaf), 39, 44, 34, 3);
  if (kind === 'pillow') {
    rect('#945e3b', 32, 42, 48, 7);
    rect('#e4b36c', 31, 41, 50, 5);
    rect('#ffe29b', 34, 41, 44, 2);
  } else if (kind === 'hop') {
    rect('#6e989f', 26, 43, 60, 6);
    for (const x of [35, 56, 77]) {
      rect('#687c7d', x - 8, 43, 16, 5);
      rect('#e2ddbd', x - 7, 42, 14, 4);
    }
  }
}
