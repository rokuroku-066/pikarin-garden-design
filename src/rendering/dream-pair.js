import { dreamColor } from './coat.js';
import { dreamScene } from '../character/dreams.js';

export const DREAM_WIDTH = 57, DREAM_HEIGHT = 30;
const gap = 10;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

// 眠る場所が同じでも、重なりをほぐした後の画面上の位置にそれぞれの泡を結ぶ。
export function dreamPlacement(figures, neighborId, bounds) {
  const focus = figures.find(f => f.focused);
  const neighbor = figures.find(f => f.id === neighborId);
  if (!focus || !neighbor || focus === neighbor || focus.pose?.moving || neighbor.pose?.moving) return null;
  const left = Math.ceil(bounds.left), right = Math.floor(bounds.right);
  const top = Math.ceil(bounds.top), bottom = Math.floor(bounds.bottom);
  if (right - left < DREAM_WIDTH) return null;
  const sleepers = [focus, neighbor].map(({ id, bounds: b }) => ({
    id, x: Math.round(b.left + b.width / 2), y: b.top + b.height / 2, box: b,
  })).sort((a, b) => a.x - b.x || a.id - b.id);
  if (sleepers.some(s => s.x < left || s.x >= right || s.y < top || s.y >= bottom)) return null;
  const [a, b] = sleepers;
  const x = clamp(Math.round((a.x + b.x - DREAM_WIDTH) / 2), left, right - DREAM_WIDTH);
  const inFront = figures.map(f => f.bounds).filter(box => box.left < x + DREAM_WIDTH && box.left + box.width > x);
  let best = null;
  for (const above of [true, false]) {
    const edge = box => above ? box.top : box.top + box.height;
    const limit = above ? Math.min(edge(a.box), edge(b.box)) : Math.max(edge(a.box), edge(b.box));
    const ideal = above ? Math.floor(limit) - DREAM_HEIGHT - gap : Math.ceil(limit) + gap;
    let y = ideal;
    // すぐ隣の子が少し上にいる場合、雲をその頭の先まで寄せる。
    inFront.sort((p, q) => above ? q.top - p.top : p.top - q.top);
    for (const box of inFront) {
      if (box.top < y + DREAM_HEIGHT && box.top + box.height > y) {
        y = above ? Math.floor(box.top) - DREAM_HEIGHT - 1 : Math.ceil(edge(box)) + 1;
      }
    }
    const shift = Math.abs(y - ideal);
    if (y < top || y + DREAM_HEIGHT > bottom || (best && shift >= best.shift)) continue;
    const dots = [];
    for (const sleeper of sleepers) {
      const tip = clamp(sleeper.x, x + 7, x + DREAM_WIDTH - 8);
      for (const portion of [1 / 3, 2 / 3]) {
        const dx = Math.round(sleeper.x + (tip - sleeper.x) * portion);
        const dy = Math.round(edge(sleeper.box) * (1 - portion) + (above ? y + DREAM_HEIGHT : y) * portion);
        if (dx - 2 < left || dx + 2 >= right || dy - 2 < top || dy + 2 >= bottom) continue;
        if (figures.some(({ bounds: box }) => dx + 3 > box.left && dx - 2 < box.left + box.width
          && dy + 3 > box.top && dy - 2 < box.top + box.height)) continue;
        dots.push([dx, dy, portion > 0.5 ? 1 : 0]);
      }
    }
    best = { x, y, dots, ids: sleepers.map(s => s.id), shift };
    if (!shift) break;
  }
  return best;
}

const colors = { butterfly: '#9ab1ff', flower: '#f789aa', fruit: '#ff8f73', play: '#ffdb68' };

// 寝ついた時刻を基準に、ひとりずつ別の速さで浮き沈みする。息が合う長さや間隔は固定しない。
export function dreamBeat(actor, tick, time) {
  const { character, personality, traits, ageTicks } = actor;
  const kind = personality.dream;
  const color = kind === 'flower' && personality.flowerDreamColor || colors[kind];
  const start = tick - character.actionTicks;
  const phase = time ? time / 1000 * (1 + traits.activity) + start * (1 + traits.metabolism) : Math.PI / 2;
  const rise = (1 + Math.sin(phase)) / 2;
  return { kind, color, page: dreamScene(character.actionTicks), ageTicks, phase, rise,
    appearance: traits.appearance, fur: dreamColor(traits.hue, '#f9ed92') };
}
