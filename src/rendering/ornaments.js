const bark = '#765238';
const grain = '#d59b57';
const leaves = [
  ['#865136', '#ea8849', '#ffcc70'],
  ['#78602f', '#f3bb4e', '#fff497'],
  ['#346956', '#67b47e', '#dded87'],
];

function mark(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function leaf(ctx, x, y, width) {
  const [edge, main, vein] = leaves[Math.round(width * 2)];
  const size = width > 0.5 ? 2 : 1;
  mark(ctx, edge, x, y - 1, 1, 7);
  mark(ctx, edge, x - size, y, size * 2 + 1, 5);
  mark(ctx, main, x - size, y + 1, size * 2, 3);
  mark(ctx, vein, x, y, 1, 3);
}

// 画素中心を回転前の羽根に戻し、斜めのフレームも隙間なく塗る。
function pinwheel(ctx, item, x, y, time, tile) {
  const radius = Math.round(tile * 0.55 + item.branchSpread * 2);
  const angle = Math.floor(time / 160) * Math.PI / 12;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const tint = Math.round(item.leafWidth * 2);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const u = dx * cos + dy * sin, v = dy * cos - dx * sin;
      const along = Math.max(Math.abs(u), Math.abs(v));
      const across = Math.abs(u) > Math.abs(v) ? v * Math.sign(u) : -u * Math.sign(v);
      const span = Math.min(along * (0.6 + item.leafWidth * 0.4), radius - along / 2);
      if (along > radius || across < -1 || across > span) continue;
      const [edge, main, vein] = leaves[Math.abs(u) > Math.abs(v) ? tint : (tint + 1) % leaves.length];
      const outline = along > radius - 1 || across < 0 || across > span - 1;
      mark(ctx, outline ? edge : across < 1 ? vein : main, x + dx, y + dy);
    }
  }
  mark(ctx, bark, x - 1, y - 1, 3, 3);
  mark(ctx, '#fff5ae', x - 1, y - 1, 2, 2);
}

function mobile(ctx, item, x, y, time, tile) {
  const spread = Math.round(tile * 0.4 + item.branchSpread * 3);
  mark(ctx, bark, x - spread - 1, y, spread * 2 + 3, 2);
  mark(ctx, grain, x - spread, y, spread * 2 + 1);
  for (const side of [-1, 0, 1]) {
    const base = x + spread * side;
    const sway = Math.round(Math.sin(time / 650 + side));
    const drop = side === 0 ? 6 : 3;
    mark(ctx, bark, base, y + 2, 1, drop);
    mark(ctx, '#fff5ae', base, y + drop);
    leaf(ctx, base + sway, y + drop + 2, side ? item.leafWidth : 1 - item.leafWidth);
  }
}

export function drawOrnament(ctx, item, tile, time) {
  const x = Math.round((item.x + 0.5) * tile), y = Math.round((item.y + 0.8) * tile);
  const height = Math.round((item.kind === 'mobile' ? 16 : 10) + tile / 4 + item.branchSpread * 3);
  mark(ctx, 'rgba(55,73,43,0.24)', x - 4, y, 10, 2);
  mark(ctx, bark, x - 1, y - height, 3, height + 1);
  mark(ctx, grain, x, y - height + 1, 1, height - 1);
  if (item.kind === 'pinwheel') pinwheel(ctx, item, x, y - height, time, tile);
  else mobile(ctx, item, x, y - height, time, tile);
  if (item.extraLeaf !== null) {
    mark(ctx, bark, x + 1, y - 5, 4);
    leaf(ctx, x + 4, y - 5, item.extraLeaf);
  }
}
