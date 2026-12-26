import { paintPixels } from './pixels.js';

const wood = [
  ' ##             ## ',
  '#wb###       ###bw#',
  '#htbbb#######bbbth#',
  ' ##thhbbrrorbhht## ',
  '  ###tbbrorybbt##  ',
  ' #wwwbbtthhttbbww# ',
  ' #hht#########thh# ',
  '  ###         ###  ',
];
const flame = [
  '      r      ',
  '     rr      ',
  '    roo      ',
  '    royr     ',
  ' r rooyor    ',
  ' rrroyyor  r ',
  ' rooyyyyoror ',
  ' royywwyyyor ',
  'royyywwwyyyor',
  'royywwwwwyyor',
  ' royywwwyyor ',
  '  royyyyyor  ',
  '   rrooor    ',
];
const colors = {
  '#': '#582e2a', b: '#8c4426', t: '#c26330', h: '#f7af52',
  r: '#ea451c', o: '#ff891e', y: '#ffdf49', w: '#fffcca',
};

// 薪と炎は住人と同じ奥行き順。照り返しだけを夜の色の上に重ねる。
export function campfireObject(fire, tile, time) {
  const x = (fire.x + .5) * tile, y = (fire.y + .5) * tile;
  const sway = Math.sin(time / 180) + .65 * Math.sin(time / 93);
  return {
    kind: 'campfire', y: fire.y + .5, index: -2,
    bounds: { left: x - 9, right: x + 10, top: y - 23, bottom: y + 5 },
    draw(ctx) {
      paintPixels(ctx, wood, colors, x - 9, y - 3);
      // 芯を薪に固定し、先端ほど大きくしならせる。
      for (const [i, row] of flame.entries()) {
        const tip = 1 - i / (flame.length - 1);
        const dx = Math.round(sway * tip * tip * 1.6);
        paintPixels(ctx, [row], colors, x - 6 + dx, y - 14 + i);
      }
      for (let i = 0; i < 3; i++) {
        const rise = Math.floor((time / 105 + 4 * i) % 12);
        const drift = Math.round(Math.sin(time / 400 + i * 2) * 2);
        ctx.fillStyle = rise < 6 ? colors.w : rise < 9 ? colors.y : colors.o;
        ctx.fillRect(x + (i - 1) * 5 + drift, y - 11 - rise, 1, 1);
      }
    },
    illuminate(ctx, darkness) {
      const glow = ctx.createRadialGradient(x, y - 7, 2, x, y - 7, 40);
      glow.addColorStop(0, '#ffbf4a');
      glow.addColorStop(.36, '#fc7525');
      glow.addColorStop(1, 'rgba(245,91,30,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = .27 + darkness * .39 + sway * .035;
      ctx.fillStyle = glow;
      ctx.fillRect(x - 40, y - 47, 80, 80);
      ctx.restore();
    },
  };
}
