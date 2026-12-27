import { mixColor } from '../core/color.js';
import { oval, sparkle } from './illustration.js';

function glow(ctx, color, radius) {
  const light = ctx.createRadialGradient(0, 0, 2, 0, 0, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, color + '00');
  oval(ctx, light, 0, 0, radius);
}

function flower(ctx, color) {
  const petal = ctx.createLinearGradient(0, -7, 0, -1);
  petal.addColorStop(0, mixColor(color, '#fffdeb', .67));
  petal.addColorStop(.4, color);
  petal.addColorStop(1, mixColor(color, '#bf3582', .53));
  for (let i = 0; i < 5; i++) {
    oval(ctx, petal, 0, -4, 2.8, 3.3);
    oval(ctx, '#ffffff90', -.9, -5.6, .46, .83, .45);
    ctx.rotate(Math.PI * 2 / 5);
  }
  oval(ctx, '#b85239', 0, .35, 2.65);
  oval(ctx, '#ffcb42', 0, -.1, 2.5);
  oval(ctx, '#fff399', -.45, -.8, 1.8, 1.4);
}

function butterfly(ctx, phase) {
  ctx.scale(.94 + .12 * Math.cos(phase * 3), 1);
  const wing = ctx.createLinearGradient(0, -6, 0, 4);
  wing.addColorStop(0, '#a2faff');
  wing.addColorStop(.53, '#6e9bff');
  wing.addColorStop(1, '#ff9bdf');
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.bezierCurveTo(1, -6, 10, -9, 8, -3);
    ctx.quadraticCurveTo(7, 0, 5, .6);
    ctx.bezierCurveTo(9, 5, 2, 8, 0, 2);
    ctx.fillStyle = wing;
    ctx.fill();
    ctx.lineWidth = .85;
    ctx.strokeStyle = '#493b89';
    ctx.stroke();
    oval(ctx, '#f6faff', 5.7, -3.3, 1.15, .82, -.75);
    oval(ctx, '#fff0bd', 3.6, 3.1, .77);
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(.1, -4, 1.7, -5.2);
    ctx.lineWidth = .56;
    ctx.strokeStyle = '#432c55';
    ctx.stroke();
    ctx.restore();
  }
  oval(ctx, '#442554', 0, .5, 1.05, 3.6);
  oval(ctx, '#442554', 0, -2.5, 1.3);
}

function fruit(ctx) {
  const skin = ctx.createRadialGradient(-2.8, -2, 0, 0, .7, 6.9);
  skin.addColorStop(0, '#ffbc74');
  skin.addColorStop(.58, '#ff5949');
  skin.addColorStop(1, '#b51f4b');
  oval(ctx, skin, 0, .7, 6.6, 6.3);
  oval(ctx, '#fff4d5', -3, -1.9, .86, 1.55, .76);
  oval(ctx, '#83372b', .25, -5.4, .6, 2.3, .25);
  oval(ctx, '#4e863d', 3.45, -5.65, 3.4, 1.7, -.54);
  oval(ctx, '#a9e269', 3.2, -6.2, 3.25, 1.12, -.54);
}

function orb(ctx) {
  glow(ctx, '#ffdb57', 13);
  oval(ctx, '#fff5a6', 0, 0, 6.25);
  oval(ctx, '#ffb228', 0, 0, 5.7);
  glow(ctx, '#fffd8c', 5.6);
  sparkle(ctx, 0, 0, 5);
  sparkle(ctx, 5, -4, 2.4);
}

export function dreamSubject(ctx, { kind, color, phase }, x, y, scale = 1, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (kind === 'flower') flower(ctx, color);
  else if (kind === 'butterfly') butterfly(ctx, phase);
  else if (kind === 'fruit') fruit(ctx);
  else orb(ctx);
  ctx.restore();
}

// 花びら、葉っぱ、光のしずく、蝶の粉。顔の両脇を通って舞い降りる。
export function dreamShower(ctx, { kind, color, phase }) {
  for (const [i, x] of [-19, -12, -4, 4, 17, 20].entries()) {
    const t = (phase / 6 + i * .67) % 1;
    const wave = Math.sin(2 * Math.PI * t);
    ctx.save();
    ctx.translate(x + wave * 2, 9 + t * 30);
    ctx.globalAlpha = Math.sin(t * Math.PI) ** .5;
    if (kind === 'butterfly') {
      sparkle(ctx, 0, 0, 2.8);
      oval(ctx, '#87f8ff', 1.8, 1.4, .78);
    } else if (kind === 'play') {
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.bezierCurveTo(5, 4, -5, 4, 0, -3);
      ctx.fillStyle = '#ffea7d';
      ctx.fill();
      oval(ctx, '#fff', -.6, .6, .56);
    } else {
      ctx.rotate(2 * wave + i);
      oval(ctx, kind === 'fruit' ? '#abef80' : color, 0, 0, 1.45, 2.65);
      oval(ctx, kind === 'fruit' ? '#629e54' : '#fff4f4aa', -.45, .45, .51, 1.9, -.2);
    }
    ctx.restore();
  }
}
