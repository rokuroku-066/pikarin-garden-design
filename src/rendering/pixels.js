// 等倍の小さな絵に使う。透明な空白を飛ばし、左右の絵で同じ原稿を使う。
export function paintPixels(ctx, rows, colors, x, y, mirror = false) {
  for (let dy = 0; dy < rows.length; dy++) {
    const row = rows[dy];
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === ' ') continue;
      ctx.fillStyle = colors[row[dx]];
      ctx.fillRect(x + (mirror ? row.length - 1 - dx : dx), y + dy, 1, 1);
    }
  }
}
