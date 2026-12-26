import { TICK_MS } from '../core/config.js';
import { drawPortrait, portraitScale } from './pikarin.js';
import { floret, heart, illustrationContext, oval, sparkle } from './illustration.js';
import { paintHabitLandscape } from './habit-landscape.js';

const WIDTH = 112, HEIGHT = 52, FRAMES = 12;
const stillFrame = double => double ? 2 : 3;

function portrait(ctx, actor, tick, x, kind, double, frame, moment) {
  const scale = portraitScale(actor, tick);
  const amount = frame < 8 ? Math.abs(Math.sin(Math.PI * (double ? 2 : 1) * frame / 7)) : 0;
  oval(ctx, '#334d3f55', x, 45, 15 * scale, 2.1);
  if (kind === 'pillow') {
    oval(ctx, '#945e3b', x, 45, 22, 4);
    oval(ctx, '#e4b36c', x, 44, 21, 3.5);
    oval(ctx, '#fff1bd', x - 10 * scale, 42, 8, 3.5, -.15);
  }
  drawPortrait(ctx, actor.traits, x, 46, scale, { habit: kind, amount });
  if (kind === 'bow') {
    const bloom = x + (moment ? 23 : x < WIDTH / 2 ? 17 : -17);
    oval(ctx, '#496b38', bloom, 45, .78, 4);
    oval(ctx, '#668d49', bloom - 1.75, 45, 2.55, 1.08, .53);
    floret(ctx, bloom, 41, moment?.color ?? '#fffef6');
  }
  const light = moment?.lights.at(-1);
  if (light && amount > 0) {
    ctx.save();
    ctx.globalAlpha = Math.sqrt(light / 100) * amount;
    for (const side of [-1, 1]) sparkle(ctx, x + side * 22 * scale, 33 - amount * 5 + side, 4);
    ctx.restore();
  }
}

// 思い出帳では、庭の時計から独立した繰り返し再生用に各コマを並べる。
function paintStrip(canvas, double, paint) {
  const ctx = illustrationContext(canvas, WIDTH * FRAMES, HEIGHT);
  for (let frame = 0; frame < FRAMES; frame++) {
    ctx.save();
    ctx.translate(WIDTH * frame, 0);
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, HEIGHT);
    ctx.clip();
    paint(ctx, frame);
    ctx.restore();
  }
  canvas.style.setProperty('--frames', FRAMES);
  canvas.style.setProperty('--duration', FRAMES * TICK_MS + 'ms');
  canvas.style.setProperty('--still', -stillFrame(double) * 100 / FRAMES + '%');
}

function drawPair(ctx, frame, parent, child, kind, entry) {
  const evening = kind === 'pillow';
  ctx.fillStyle = evening ? '#586683' : '#e3f0d1';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = evening ? '#71857a' : '#b6d28c';
  ctx.fillRect(0, 35, WIDTH, HEIGHT - 35);
  heart(ctx, 56, 10);
  portrait(ctx, parent, entry.seenTick, 28, kind, entry.double, frame);
  portrait(ctx, child, entry.learnedTick, 84, kind, entry.double, frame);
}

export function paintHabitPair(canvas, parent, child, kind, entry) {
  paintStrip(canvas, entry.double, (ctx, frame) => drawPair(ctx, frame, parent, child, kind, entry));
}

export function paintHabitFrame(canvas, { parent, learner, habit, entry }, elapsed, reduced) {
  const ctx = illustrationContext(canvas, WIDTH, HEIGHT);
  const frame = reduced ? stillFrame(entry.double) : elapsed % FRAMES;
  drawPair(ctx, frame, parent, learner, habit, entry);
}

export function paintHabitMoment(canvas, actor, kind, item, style, config) {
  paintStrip(canvas, style.double, (ctx, frame) => {
    paintHabitLandscape(ctx, config, item, frame);
    portrait(ctx, actor, item.learnedTick, WIDTH / 2, kind, style.double, frame, item);
  });
}
