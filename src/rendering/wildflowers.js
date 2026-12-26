import { mixColor } from '../core/color.js';
import { traitValue } from '../simulation/heritage.js';
import { hash } from './hash.js';
import { illustrationContext, oval } from './illustration.js';

// 株元はマスの内側に収め、高く育つ株ほど南に寄せる。開花や風で位置を変えない。
export function flowerLayout(flower) {
  const h = hash(flower.x, flower.y, flower.id);
  const span = Math.min(6, 8 - Math.round(traitValue(flower, 'height') * 4));
  return {
    x: flower.x + .25 + ((h >>> 8) % 6) / 12,
    y: flower.y + 1 - (span - (h >>> 20) % span) / 12,
    h,
  };
}

export function blossomName(heritage) {
  const spread = traitValue(heritage, 'branchSpread');
  return spread < .25 ? '四弁' : spread < .45 ? '杯形' : spread < .55 ? '五弁' : spread < .75 ? '八重' : '星形';
}

// 庭と見本で花弁の数をそろえる。
export function petalCount(name) {
  return { '四弁': 4, '八重': 10, '星形': 6 }[name] ?? 5;
}

export function paintBlossom(canvas, color, heritage) {
  const ctx = illustrationContext(canvas, 24, 24);
  const name = blossomName(heritage), count = petalCount(name);
  const step = 2 * Math.PI / (name === '八重' ? 5 : count);
  ctx.save();
  ctx.translate(12, 12);
  ctx.strokeStyle = mixColor(color, '#542d2c', .55);
  ctx.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    const inner = i >= 5 && name === '八重';
    const angle = name === '杯形' ? (i - 2) * .72 : (i + (inner ? .5 : 0)) * step;
    const d = inner ? 3.5 : 6;
    oval(ctx, inner ? mixColor(color, '#fffbd2', .42) : color,
      Math.sin(angle) * d, -Math.cos(angle) * d, name === '星形' ? 2.55 : inner ? 2.8 : 4.1,
      inner ? 3.4 : 5, angle);
    ctx.stroke();
  }
  oval(ctx, '#b1672a', 0, 0, 3.8);
  oval(ctx, '#ffda60', 0, -.5, 3.2);
  oval(ctx, '#fff5b7', -.8, -1.5, 1.3);
  ctx.restore();
}
