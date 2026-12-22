import { mixColor } from '../core/color.js';
import { favoriteFlower } from '../character/flower-memory.js';
import { stageOf } from '../simulation/actors.js';
import { distance } from '../simulation/spatial.js';
import { CHEEK_COLORS } from './coat.js';
import { paintPixels } from './pixels.js';

const bud = ['  #  ', ' #c# ', '#whc#', '#hcs#', ' #s# ', '  #  '];
const young = ['  ###  ', ' #chc# ', '#chhhc#', '#chwcc#', '#scwcs#', ' #scs# ', '  ###  '];
const open = [
  '   ###   ', ' ##ccc## ', ' #hchhc# ', '#chhwhcc#', '#chwwwhc#',
  '#cshwhcs#', ' #schcs# ', '  #sss#  ', '   ###   ',
];
const sprig = ['   gg', '  glg', ' glg ', 'ggg  '];
const knot = [' ### ', '#ggh#', ' #w# ', ' #w# '];
const wood = '#694131';

// 個体番号順の住人から、今ここに住む子だけを寝床の説明と同じ順に並べる。
export function homeLights(world, nest) {
  if (!nest.repairs || !nest.leaves || !nest.twigs) return [];
  return world.characters.filter(a => a.groupId === nest.id).slice(-5).map(actor => ({
    id: actor.id,
    stage: stageOf(actor),
    color: favoriteFlower(actor)?.color ?? CHEEK_COLORS[actor.traits.appearance.cheek] ?? '#ffbd91',
    light: actor.character.light / 100 * Math.max(0, 1 - distance(actor.character, nest) / 3),
  }));
}

function lantern(ctx, x, y, { stage, color }, glow) {
  const pixels = stage === 'baby' ? bud : stage === 'young' ? young : open;
  const colors = { '#': mixColor('#653b35', color, glow * .25), c: color, s: mixColor(color, '#764253', .55),
    h: mixColor(color, '#fffdd7', .12 + glow * .88), w: mixColor(color, '#ffffff', Math.min(1, .16 + glow * 1.6)) };
  paintPixels(ctx, pixels, colors, x - Math.floor(pixels[0].length / 2), y);
  if (stage === 'elder') {
    paintPixels(ctx, [' g ', 'yhy', 'y y'], { g: wood, h: '#fffdc5', y: '#ffbf45' }, x - 1, y + pixels.length);
  }
}

export function drawHomeLights(ctx, x, y, lamps, darkness, behind) {
  const span = 20 + lamps.length;
  // 宝物台の手前へたるませる。地図の下端では奥に立てた枝の間へ掛ける。
  const top = y + (behind ? -43 : 7);
  const sag = dx => top + Math.round(5 * (1 - (dx / span) ** 2));
  const gap = lamps.length === 5 ? 10 : 12;
  // 光のにじみは糸・木目・隣の灯りの芯よりも奥。
  const lights = lamps.map((lamp, i) => {
    const dx = (i - (lamps.length - 1) / 2) * gap;
    const px = x + dx, py = sag(dx) + 2, glow = Math.sqrt(lamp.light * darkness);
    if (glow > 0) {
      const cy = py + (lamp.stage === 'baby' ? 3 : 4);
      const halo = ctx.createRadialGradient(px, cy, 2, px, cy, 14);
      halo.addColorStop(0, lamp.color);
      halo.addColorStop(1, lamp.color + '00');
      ctx.save();
      ctx.globalAlpha *= glow;
      ctx.fillStyle = halo;
      ctx.fillRect(px - 14, cy - 14, 28, 28);
      ctx.restore();
    }
    return { lamp, px, py, glow };
  });
  for (const side of [-1, 1]) {
    const px = x + span * side;
    const foot = behind ? y : top + 14;
    ctx.fillStyle = wood;
    ctx.fillRect(px - 1, top - 2, 3, foot - top + 2);
    ctx.fillRect(px - 2, foot - 2, 5, 2);
    ctx.fillStyle = '#e7a357';
    ctx.fillRect(px, top - 1, 1, foot - top - 1);
    paintPixels(ctx, sprig, { g: '#406544', l: '#c5ef73' }, px + (side < 0 ? -4 : 0), top - 4, side < 0);
  }
  for (let dx = -span; dx <= span; dx++) {
    const py = sag(dx);
    ctx.fillStyle = wood;
    ctx.fillRect(x + dx, py, 1, 2);
    ctx.fillStyle = '#f6cb76';
    ctx.fillRect(x + dx, py, 1, 1);
  }
  for (const dx of [-span, span]) {
    paintPixels(ctx, knot, { '#': wood, g: '#f4b95c', h: '#ffffba', w: '#cf874d' }, x + dx - 2, top - 1);
  }
  for (const { lamp, px, py, glow } of lights) lantern(ctx, px, py, lamp, glow);
}
