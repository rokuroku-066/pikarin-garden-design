// パネルと小窓で使う挿絵。表示時の拡大に合わせて描画領域を用意する。
export function illustrationContext(canvas, width, height) {
  const scale = 2;
  if (canvas.width !== width * scale) canvas.width = width * scale;
  if (canvas.height !== height * scale) canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

export function oval(ctx, color, x, y, radiusX, radiusY = radiusX, angle = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, radiusX, radiusY, angle, 0, Math.PI * 2);
  ctx.fill();
}

export function heart(ctx, x, y, color = '#ee827c') {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + 3);
  ctx.bezierCurveTo(x - 8, y - 2, x - 2, y - 5, x, y - 2);
  ctx.bezierCurveTo(x + 2, y - 5, x + 8, y - 2, x, y + 3);
  ctx.fill();
}

export function sparkle(ctx, x, y, size = 2) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = '#fff9d9';
  ctx.beginPath();
  ctx.moveTo(0, -1);
  for (let i = 0; i < 4; i++) {
    ctx.quadraticCurveTo(.11, -.11, 1, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.fill();
  ctx.restore();
}

export function floret(ctx, x, y, color) {
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    oval(ctx, color, x + Math.sin(angle) * 1.8, y - Math.cos(angle) * 1.8, 1.28, 1.61, angle);
  }
  oval(ctx, '#db7a31', x, y, 1.23);
  oval(ctx, '#ffde5e', x, y - .22, .93);
}
