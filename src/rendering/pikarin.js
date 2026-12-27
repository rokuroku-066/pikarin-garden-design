import { ADULT_AGE } from '../simulation/actors.js';
import { mixColor } from '../core/color.js';
import { coatTone, CHEEK_COLORS } from './coat.js';
import { oval } from './illustration.js';

export const BODY_HEIGHT = 40;

export function pikarinScale(ageTicks = ADULT_AGE, size = 'medium') {
  const height = size === 'small' ? 37 : size === 'large' ? 43 : BODY_HEIGHT;
  const growth = Math.min(1, 0.55 + ageTicks / ADULT_AGE * 0.45);
  return growth * (height / BODY_HEIGHT);
}

export function portraitScale(actor, tick) {
  const age = actor.origin === 'birth' ? tick - actor.bornTick : undefined;
  return pikarinScale(age, actor.traits.appearance.size);
}

function face(ctx, cheek, turn, closed, gaze, delighted) {
  ctx.save();
  ctx.translate(turn * 7.2, gaze === 'up' ? -5 : gaze === 'down' ? 1.9 : 0);
  ctx.scale(turn ? .79 : 1, 1);
  for (const side of [-1, 1]) {
    if (!turn || side !== turn) {
      const flush = ctx.createRadialGradient(side * 11, 1, 1, side * 11, 1, 4.6);
      flush.addColorStop(0, cheek);
      flush.addColorStop(1, cheek + '00');
      oval(ctx, flush, side * 11, 1, 5, 4.6);
    }
    const x = side * 6.4;
    if (closed || delighted) {
      ctx.beginPath();
      ctx.moveTo(x - 2.4, -3);
      ctx.quadraticCurveTo(x, delighted ? -6 : -1.3, x + 2.4, -3);
      ctx.strokeStyle = '#5f3923';
      ctx.lineWidth = 1.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    } else {
      const y = gaze === 'down' ? -2 : -3.3;
      oval(ctx, '#291b1a', x, y, 2.5, 3.1);
      oval(ctx, '#fff', x - .75, y - 1.1, .96);
      oval(ctx, '#926748', x + .38, y + 1.65, 1, .6);
    }
  }
  ctx.beginPath();
  ctx.moveTo(-2.2, -1.15);
  ctx.quadraticCurveTo(-.75, -.58, 0, -1.45);
  ctx.quadraticCurveTo(.75, -.58, 2.2, -1.15);
  ctx.bezierCurveTo(2.12, closed ? 1 : 5, -2.12, closed ? 1 : 5, -2.2, -1.15);
  ctx.fillStyle = '#743b30';
  ctx.fill();
  if (!closed) oval(ctx, '#f6887c', 0, 1.83, 1.42, 1);
  ctx.restore();
}

// 足元を固定し、日齢と体格を身長に反映する。しぐさの大きさは庭の姿勢と同じく0～1。
export function drawPortrait(ctx, traits, x, y, scale = 1, options = {}) {
  const { facing, habit, amount = 0, holding, seed, lookUp, reach = 0, embrace } = options;
  const turn = facing === 'right' ? 1 : facing === 'left' ? -1 : 0;
  const asleep = habit === 'pillow';
  const fruit = habit === 'fruit';
  const bow = habit === 'bow' ? amount : 0;
  const color = coatTone(traits.hue).color;
  const shadow = mixColor(color, '#bb681e', .48);
  const light = mixColor(color, '#fffffa', .48);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  for (const side of [-1, 1]) {
    const foot = side * 7 - turn * 1.8;
    oval(ctx, shadow, foot, -4.2, 4.55, 4.2);
    oval(ctx, color, foot, -5.1, 4.25, 4);
  }
  const radius = asleep ? 13.1 : 18 - 2.1 * bow;
  ctx.translate(turn * bow * 1.8, -radius - (asleep ? 1 : 4));
  ctx.scale(1, radius / 18);
  const coat = ctx.createRadialGradient(-6, -9, 1, 0, 0, 19);
  coat.addColorStop(0, light);
  coat.addColorStop(.64, color);
  coat.addColorStop(1, shadow);
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.bezierCurveTo(-20, -18, -28, 18, 0, 18);
  ctx.bezierCurveTo(28, 18, 20, -18, 0, -18);
  ctx.fillStyle = coat;
  ctx.fill();
  const gaze = lookUp ? 'up' : fruit || holding || bow > 0 ? 'down' : null;
  face(ctx, CHEEK_COLORS[traits.appearance.cheek] ?? '#ffb870', turn, asleep || bow > .5, gaze, !!embrace);
  if (seed) {
    oval(ctx, '#86522b', -10, -10, 1.6, 2, -.58);
    for (const angle of [-1.3, -.7, -.1]) {
      oval(ctx, '#fffefa', -11 + Math.sin(angle) * 2, -11 - Math.cos(angle) * 2, .79, 2.7, angle);
    }
  }
  // 抱えるものは胸の前、左右の手の奥に置く。体格や成長と一緒に拡大する。
  if (embrace) embrace(ctx, 0, 15);
  const lift = fruit ? 2.8 * amount : 0;
  const armX = holding || fruit ? 6 : asleep || turn ? 10 : 16;
  const armY = holding || fruit ? 10 - lift : 7;
  for (const side of [-1, 1]) {
    if (turn === side && !holding && !fruit && !asleep) continue;
    const x = (embrace ? 9 : armX + 2 * reach) * side;
    const y = embrace ? 13 : asleep ? 10 - (side < 0 ? amount * 5 : 0) : armY - 10 * reach;
    oval(ctx, shadow, x, y, 3.45, 4.8, side * -.55);
    oval(ctx, color, x, y - .86, 3.25, 4.18, side * -.55);
  }
  if (fruit) {
    oval(ctx, '#bd4325', 0, 10.4 - lift, 4.82);
    oval(ctx, '#f87743', -.4, 9.8 - lift, 4.25);
    oval(ctx, '#fff7b2', -2, 8.5 - lift, .98);
    oval(ctx, '#649445', 2.9, 6.75 - lift, 2.4, 1.05, -.43);
  }
  ctx.restore();
}
