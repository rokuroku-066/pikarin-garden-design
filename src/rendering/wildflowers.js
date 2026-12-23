import { mixColor } from '../core/color.js';
import { traitValue } from '../simulation/heritage.js';
import { breeze } from './meadow-wind.js';
import { hash, paintPixels } from './pixels.js';

// 株元は生育段階や周りの株によらず固定する。花の芯が同じマスに残る分だけ散らす。
export function flowerLayout(flower, tile, time = 0, rainy = false) {
  const h = hash(flower.x, flower.y, flower.id);
  const height = 3 + Math.round(traitValue(flower, 'height') * 4);
  const top = Math.max(tile / 2, height + 1);
  const x = flower.x * tile + 3 + (h >>> 8) % (tile - 6);
  const y = flower.y * tile + top + (h >>> 20) % (tile - top);
  const headX = x + breeze(time, h % 31 / 5, rainy);
  return { x, y, headX, headY: y - height, depth: y / tile, h };
}

// r は日を受けた縁、p は花色、s は陰。芯を中心に7×7 pxで共通にする。
const four = {
  name: '四弁', rows: [
    ' rr rr ',
    'rpp ppr',
    'sppwpps',
    ' pogop ',
    'rppbppr',
    ' pp pp ',
    ' ss ss ',
  ],
};
const cup = {
  name: '杯形', rows: [
    'r  r  r',
    'prrprrp',
    'pppwppp',
    'ppogopp',
    'sppbpps',
    ' sppps ',
    '  sss  ',
  ],
};
const five = {
  name: '五弁', rows: [
    '  rrr  ',
    'r ppp r',
    'prpwprp',
    'ppogopp',
    'sppbpps',
    ' pp pp ',
    ' ss ss ',
  ],
};
const double = {
  name: '八重', rows: [
    '  rrr  ',
    ' rpprr ',
    'rrswspr',
    'psogopr',
    'prpbpss',
    ' srrps ',
    '  sss  ',
  ],
};
const star = {
  name: '星形', rows: [
    '   r   ',
    'r rpr r',
    'prpwprp',
    ' pogop ',
    ' spbps ',
    ' ppspp ',
    ' s   s ',
  ],
};

function blossomForm(heritage) {
  const spread = traitValue(heritage, 'branchSpread');
  return spread < .25 ? four : spread < .45 ? cup : spread < .55 ? five : spread < .75 ? double : star;
}

export const blossomName = heritage => blossomForm(heritage).name;

function petals(heritage) {
  const form = blossomForm(heritage);
  const cluster = traitValue(heritage, 'flowerCluster');
  if (cluster >= .34) return form.rows;
  const rows = form.rows.slice();
  rows[5] = 'p' + rows[5].slice(1, 6) + 'p';
  return rows;
}

// 花粉の記録が残る間だけ、芯の両側に親の花色を置く。主花と脇花の色は変えない。
function colors(tint, rim, shade, pollen) {
  return { r: rim, p: tint, s: shade, w: '#fff4a3', o: pollen ?? '#ef912d', g: '#ffdb55', b: '#b36c29' };
}

export function drawBlossom(ctx, x, y, flower, tint, rim, shade) {
  const pollen = flower.pollen?.heritage?.color;
  paintPixels(ctx, petals(flower.heritage), colors(tint, rim, shade, pollen), x - 3, y - 3);
}

// 花弁を寄せたときも、上端の切れ込みを残す。
export function foldedTips(ctx, x, y, heritage, rim) {
  const form = blossomForm(heritage);
  ctx.fillStyle = rim;
  if (form === four || form === cup) {
    ctx.fillRect(x - 1, y - 3, 1, 1);
    ctx.fillRect(x + 1, y - 3, 1, 1);
  } else if (form === double || form === five) {
    ctx.fillRect(x - 1, y - 3, form === double ? 2 : 3, 1);
  } else ctx.fillRect(x, y - 3, 1, 1);
}

// 見本は開いた主花だけを2倍にする。地色が明るいパネルでは外側に細い縁を添える。
export function paintBlossom(canvas, color, heritage) {
  const rows = petals(heritage);
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#75583c';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === ' ') continue;
      ctx.fillRect(x * 2 + 1, y * 2, 2, 4);
      ctx.fillRect(x * 2, y * 2 + 1, 4, 2);
    }
  });
  ctx.save();
  ctx.translate(1, 1);
  ctx.scale(2, 2);
  paintPixels(ctx, rows, colors(color, mixColor(color, '#fffced', .55), mixColor(color, '#80325c', .44)), 0, 0);
  ctx.restore();
}
