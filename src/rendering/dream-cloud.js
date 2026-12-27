import { oval, sparkle } from './illustration.js';

// 一人なら中央に、二人ならそれぞれの頭上に雲のふくらみを作る。
function outline(width, height, pair) {
  const path = new Path2D();
  const mid = width / 2;
  path.moveTo(12, 16);
  path.bezierCurveTo(12, 10, 17, 6, 23, 8);
  if (pair) {
    path.bezierCurveTo(28, 0, 41, .5, 49, 7);
    path.quadraticCurveTo(mid, 3, width - 49, 7);
    path.bezierCurveTo(width - 41, .5, width - 28, 0, width - 23, 8);
  } else {
    path.bezierCurveTo(30, .5, width - 30, .5, width - 23, 8);
  }
  path.bezierCurveTo(width - 17, 6, width - 12, 10, width - 12, 16);
  path.bezierCurveTo(width + 1, 17, width, 37, width - 11, 38);
  path.quadraticCurveTo(width - 15, 48, width - 27, 45);
  if (pair) {
    path.quadraticCurveTo(width - 37, height + 1, mid + 11, 47);
    path.quadraticCurveTo(mid, height, mid - 11, 47);
    path.quadraticCurveTo(37, height + 1, 27, 45);
  } else {
    path.quadraticCurveTo(mid, height + 2, 27, 45);
  }
  path.quadraticCurveTo(15, 48, 11, 38);
  path.bezierCurveTo(0, 37, -1, 17, 12, 16);
  path.closePath();
  return path;
}

function nightSky(ctx, width, height) {
  const sky = ctx.createLinearGradient(0, 3, 0, height - 6);
  sky.addColorStop(0, '#22285d');
  sky.addColorStop(.43, '#5152a1');
  sky.addColorStop(.77, '#ad86c6');
  sky.addColorStop(1, '#ffc7ad');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  for (const [x, y, r] of [[.11, 24, 1.7], [.29, 13, 1.4], [.66, 11, 1.8], [.87, 27, 1.6]]) {
    sparkle(ctx, x * width, y, r);
  }
  for (const [x, y] of [[.09, 30], [.18, 21], [.24, 16], [.34, 17], [.41, 8], [.5, 15],
    [.65, 14], [.78, 11], [.82, 18], [.89, 21], [.92, 29], [.72, 31], [.47, 26]]) {
    oval(ctx, '#fff5da', x * width, y, .45);
  }
  // 二層の雲の間から夕焼けの色をのぞかせる。
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side === 1 ? 0 : width, 0);
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(0, 28);
    ctx.quadraticCurveTo(8, 26, 12, 33);
    ctx.quadraticCurveTo(20, 31, 23, 37);
    ctx.quadraticCurveTo(30, 36, 36, 44);
    ctx.lineTo(0, height);
    ctx.fillStyle = '#ffe4f36b';
    ctx.fill();
    ctx.restore();
  }
  const mist = ctx.createLinearGradient(0, 35, 0, height);
  mist.addColorStop(0, '#ffeadc');
  mist.addColorStop(1, '#e8d8ff');
  for (let i = 0; i <= width; i += 12) {
    const edge = Math.min(i, width - i);
    oval(ctx, mist, i, 40 + Math.min(8, edge / 3) + Math.sin(i), 10, 7);
  }
}

export function dreamCloud(ctx, { x, y, width, height, ids, dots }, paint) {
  for (const [a, b, large] of dots) {
    const r = large ? 2.25 : 1.4;
    oval(ctx, '#d7cefd', a, b, r);
    oval(ctx, '#fffdf3', a, b - r * .18, r * .89, r * .8);
  }
  ctx.translate(x, y);
  const frame = outline(width, height, ids.length === 2);
  ctx.save();
  ctx.clip(frame);
  nightSky(ctx, width, height);
  paint();
  ctx.restore();

  const rim = ctx.createLinearGradient(0, 0, 0, height);
  rim.addColorStop(0, '#fffdf2');
  rim.addColorStop(.6, '#fff7fa');
  rim.addColorStop(1, '#d1c7fa');
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4.1;
  ctx.strokeStyle = '#a9a8f67a';
  ctx.stroke(frame);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = rim;
  ctx.stroke(frame);
}
