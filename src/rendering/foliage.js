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

  // 房の中心を動かさず、葉が減った姿も整数ドットで描く。
  return function draw(ctx, { x, y, rx, ry, reverse }, colors, tones) {
    if (!rx || !ry) return;
    const width = rx * 2 + 1, height = ry * 2 + 1;
    for (let tone = 0; tone < bands.length; tone++) {
      ctx.fillStyle = colors[tones ? tones[tone] : tone];
      const lines = bands[tone];
      for (let i = 0; i < lines.length; i += 3) {
        const row = lines[i];
        const top = Math.ceil(row * height / sourceHeight - .5);
        const bottom = Math.ceil((row + 1) * height / sourceHeight - .5);
        if (top === bottom) continue;
        const left = Math.round(lines[i + 1] * width / sourceWidth);
        const right = Math.round(lines[i + 2] * width / sourceWidth);
        if (right === left) continue;
        ctx.fillRect(x - rx + (reverse ? width - right : left), y - ry + top, right - left, bottom - top);
      }
    }
  };
}
