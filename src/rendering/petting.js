import { drawHeart } from './expressions.js';
import { paintPixels } from './pixels.js';

const colors = { '#': '#592503', '.': '#fcec9c', s: '#f4d379' };
const side = ['     #...', '     ##..', '      #..', '      ##.', '       #.', '       ##', '        #'];
const hand = [
  '   #### ',
  '  ##..##',
  ' ##....#',
  ' #.....#',
  '##.....#',
  '#s....##',
  '##sss## ',
  ' #####  ',
];
// 小さな体では等倍の輪郭を間引かず、手先の幅に収まる絵から拡大する。
const mediumHand = ['  ### ', ' #...#', ' #...#', '#...s#', '#sss# ', ' ###  '];
const smallHand = [' ## ', '#..#', '#.s#', ' ## '];
const hands = [{ pixels: hand, x: 0 }, { pixels: mediumHand, x: 16 }, { pixels: smallHand, x: 28 }];
const armY = 26;
export const PETTING_SHEET_HEIGHT = side.length + hand.length;

// 手のある高さだけ、原稿の左右の輪郭をつないだ帯と左右の手を用意する。
export function paintPettingParts(ctx, top) {
  ctx.drawImage(ctx.canvas, 9, armY, 26, side.length, 9, top, 26, side.length);
  paintPixels(ctx, side, colors, 0, top);
  paintPixels(ctx, side, colors, 35, top, true);
  for (const { pixels, x } of hands) {
    paintPixels(ctx, pixels, colors, x, top + side.length);
    paintPixels(ctx, pixels, colors, x + pixels.length, top + side.length, true);
  }
}

export function drawPettingBody(ctx, sheet, x, top, wave) {
  const below = armY + side.length;
  ctx.drawImage(sheet, x, 0, 44, armY, 0, 0, 44, armY);
  // 手を振る側だけを差し替え、もう一方は原稿のまま残す。
  if (!wave) ctx.drawImage(sheet, x, top, 44, side.length, 0, armY, 44, side.length);
  else {
    ctx.drawImage(sheet, x, wave.right ? armY : top, 22, side.length, 0, armY, 22, side.length);
    ctx.drawImage(sheet, x + 22, wave.right ? top : armY, 22, side.length, 22, armY, 22, side.length);
  }
  ctx.drawImage(sheet, x, below, 44, 44 - below, 0, below, 44, 44 - below);
}

function pairPosition(kind, lift, sunbath) {
  if (kind === 'cheer') return { inward: 0, y: 26 - Math.round(12 * lift) };
  if (kind === 'treasure') return { inward: 8, y: 28 - lift };
  if (sunbath) return { inward: Math.round(7 * lift), y: 27 - Math.round(2 * lift) };
  const inward = Math.round(4 * lift);
  return { inward, y: 25 - inward };
}

// 頬の赤みが手先にはみ出さないよう、顔より後に重ねる。
export function drawPettingHands(ctx, sheet, x, top, { lift, rise, right, kind }, sunbath = false) {
  if (lift || sunbath) {
    const width = hand.length * ctx.getTransform().d;
    const part = hands.find(h => h.pixels.length <= width) ?? hands.at(-1);
    const size = part.pixels.length, left = x + part.x;
    if (right != null) {
      const reach = 2 + Math.round(lift * 3);
      ctx.drawImage(sheet, left + (right ? size : 0), top + side.length,
        size, size, right ? 36 - reach : reach, 25 - Math.round(lift * 6), 8, 8);
    } else {
      const { inward, y } = pairPosition(kind, lift, sunbath);
      ctx.drawImage(sheet, left, top + side.length, size, size, 2 + inward, y, 8, 8);
      ctx.drawImage(sheet, left + size, top + side.length, size, size, 34 - inward, y, 8, 8);
      if (sunbath) drawSunbeam(ctx, y + 5, lift);
      if (kind === 'cheer' && y < 19) {
        // 上げ切った手の上に、小さな子でも残る短い二本の線。
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#f6a335';
          ctx.fillRect(21 + side * 16, y - 9, 2, 6);
          ctx.fillRect(21 + side * 20, y - 6, 2, 4);
          ctx.fillStyle = '#fff7b9';
          ctx.fillRect(21 + side * 16, y - 9, 2, 4);
          ctx.fillRect(21 + side * 20, y - 6, 2, 2);
        }
      }
    }
  }
  if (rise != null) drawHeart(ctx, 40 - Math.round(rise / 2), 9 - rise);
}

// 小さな子でも光の芯が消えないように中央の2列を残す。
function drawSunbeam(ctx, y, lift) {
  const radius = 1 + Math.round(3 * lift);
  // 縁を一段ずつ細めて、光が大きい時も手のひらと口元の間に収める。
  ctx.fillStyle = '#cd641f';
  for (let x = 1; x <= radius + 1; x++) {
    const h = radius + 2 - x;
    ctx.fillRect(22 - x, y - h, 2 * x, 2 * h);
  }
  ctx.fillStyle = '#ffae37';
  ctx.fillRect(22 - radius, y - 1, 2 * radius, 2);
  ctx.fillRect(21, y - radius, 2, 2 * radius);
  ctx.fillStyle = '#fffde1';
  const core = Math.ceil(radius / 2);
  ctx.fillRect(22 - core, y - core, 2 * core, 2 * core);
}
