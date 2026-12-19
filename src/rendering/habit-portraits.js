import { TICK_MS } from '../core/config.js';
import { drawPikarin, pikarinScale } from './pikarin.js';
import { drawHeart } from './expressions.js';

const WIDTH = 112, HEIGHT = 52, FRAMES = 12;

function backdrop(ctx, kind) {
  const rect = (color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const evening = kind === 'pillow';
  rect(evening ? '#586683' : '#e3f0d1', 0, 0, WIDTH, HEIGHT);
  rect(evening ? '#71857a' : '#b6d28c', 0, 35, WIDTH, HEIGHT - 35);
  drawHeart(ctx, 56, 10);
  for (const x of [3, 105]) {
    rect(evening ? '#fff4bb' : '#fffdf1', x, 10, 3, 1);
    rect(evening ? '#fff4bb' : '#fffdf1', x + 1, 9, 1, 3);
    rect(evening ? '#506e65' : '#7da769', x, 42, 3, 1);
    rect(evening ? '#506e65' : '#7da769', x + 1, 40, 1, 2);
  }
  for (const x of [28, 84]) {
    rect(evening ? '#455d58' : '#8fb26c', x - 14, 43, 28, 4);
    if (kind === 'hop') {
      rect('#8c9688', x - 11, 43, 22, 5);
      rect('#f8eac7', x - 10, 43, 20, 3);
    }
    if (evening) {
      rect('#a57b4a', x - 20, 42, 40, 7);
      rect('#e7bf76', x - 19, 42, 38, 4);
    }
  }
}

function portrait(ctx, actor, tick, x, kind, double, frame) {
  // 当時の大きさ。庭で生まれた子だけが小さな体から育つ。
  const scale = pikarinScale(actor.origin === 'birth' ? tick - actor.bornTick : undefined);
  ctx.save();
  ctx.translate(x, 46);
  ctx.scale(scale, scale);
  drawPikarin(ctx, 0, 0, { hue: actor.traits.hue, habit: kind, doubleHabit: double, habitTicks: frame,
    action: kind === 'pillow' ? 'sleep' : kind === 'fruit' ? 'eat' : 'idle',
    carrying: kind === 'fruit' ? 'fruit' : null });
  ctx.restore();
  if (kind === 'pillow') {
    ctx.fillStyle = '#e4ab68';
    ctx.fillRect(x - 20, 39, 12, 6);
    ctx.fillStyle = '#fff1bd';
    ctx.fillRect(x - 19, 38, 10, 5);
  } else if (kind === 'bow') {
    x += x < WIDTH / 2 ? 14 : -14;
    ctx.fillStyle = '#577c50';
    ctx.fillRect(x - 1, 44, 2, 5);
    ctx.fillRect(x - 3, 46, 3, 2);
    ctx.fillStyle = '#fffef6';
    ctx.fillRect(x - 4, 40, 8, 4);
    ctx.fillRect(x - 2, 38, 4, 8);
    ctx.fillStyle = '#f2b047';
    ctx.fillRect(x - 1, 41, 2, 2);
  }
}

// 同じ動きの比較用。過去の庭を進めず、実際のしぐさの各コマを横に並べる。
export function paintHabitPair(canvas, parent, child, kind, entry) {
  canvas.width = WIDTH * FRAMES;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  for (let frame = 0; frame < FRAMES; frame++) {
    backdrop(ctx, kind);
    portrait(ctx, parent, entry.seenTick, 28, kind, entry.double, frame);
    portrait(ctx, child, entry.learnedTick, 84, kind, entry.double, frame);
    ctx.translate(WIDTH, 0);
  }
  const still = entry.double || kind === 'hop' ? 1 : 3;
  canvas.style.setProperty('--frames', FRAMES);
  canvas.style.setProperty('--duration', FRAMES * TICK_MS + 'ms');
  canvas.style.setProperty('--still', -still * 100 / FRAMES + '%');
}
