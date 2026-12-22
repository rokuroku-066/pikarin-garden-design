// 数字は影から光までの5色。色ごとに横線をまとめ、房を描く時の色の切り替えを抑える。
export function leafCluster(pattern) {
  const sourceWidth = pattern[0].length, sourceHeight = pattern.length;
  const rows = Array.from({ length: 5 }, () => []);
  pattern.forEach((row, y) => {
    for (const run of row.matchAll(/(\d)\1*/g)) {
      rows[run[1]].push(y, run.index, run.index + run[0].length);
    }
  });
  // 絵柄ごとに一度だけ、各横線の行・始点・終点を3バイトで保存する。
  const bands = rows.map(row => Uint8Array.from(row));
  const shapes = new Map();

  // 房の中心を動かさず、葉が減った姿も整数ドットで描く。
  function rectangles(rx, ry, reverse, visit) {
    const width = rx * 2 + 1, height = ry * 2 + 1;
    for (let tone = 0; tone < bands.length; tone++) {
      const lines = bands[tone];
      for (let i = 0; i < lines.length; i += 3) {
        const row = lines[i];
        const top = Math.ceil(row * height / sourceHeight - .5);
        const bottom = Math.ceil((row + 1) * height / sourceHeight - .5);
        if (top === bottom) continue;
        const left = Math.round(lines[i + 1] * width / sourceWidth);
        const right = Math.round(lines[i + 2] * width / sourceWidth);
        if (right === left) continue;
        visit(tone, (reverse ? width - right : left) - rx, top - ry, right - left, bottom - top);
      }
    }
  }

  return function draw(ctx, { x, y, rx, ry, reverse }, colors, tones) {
    if (!rx || !ry) return;
    if (typeof Path2D === 'undefined' || !ctx.fill) {
      rectangles(rx, ry, reverse, (tone, dx, dy, w, h) => {
        ctx.fillStyle = colors[tones ? tones[tone] : tone];
        ctx.fillRect(x + dx, y + dy, w, h);
      });
      return;
    }
    const key = (reverse ? -rx : rx) + ',' + ry;
    let paths = shapes.get(key);
    if (!paths) {
      paths = bands.map(() => new Path2D());
      rectangles(rx, ry, reverse, (tone, dx, dy, w, h) => paths[tone].rect(dx, dy, w, h));
      if (shapes.size >= 256) shapes.delete(shapes.keys().next().value);
      shapes.set(key, paths);
    }
    ctx.save();
    ctx.translate(x, y);
    for (let tone = 0; tone < paths.length; tone++) {
      ctx.fillStyle = colors[tones ? tones[tone] : tone];
      ctx.fill(paths[tone]);
    }
    ctx.restore();
  };
}
