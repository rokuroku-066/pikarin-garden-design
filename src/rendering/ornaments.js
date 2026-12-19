import { paintPixels } from './pixels.js';

const bark = '#73452f';
const grain = '#c17d43';
const glint = '#efb865';
const leaves = [
  ['#864233', '#c85d39', '#f78949', '#ffd379'],
  ['#825227', '#d29536', '#ffc660', '#fff3a1'],
  ['#336455', '#4c9367', '#85c76d', '#def286'],
];
const narrowLeaf = ['  0  ', ' 030 ', ' 0320', ' 0210', '  00 ', '  0  '];
const broadLeaf = ['  0  ', ' 030 ', '03220', '02310', ' 0210', '  00 ', '  0  '];

function mark(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function leaf(ctx, x, y, width, mirror = false) {
  paintPixels(ctx, width > .5 ? broadLeaf : narrowLeaf, leaves[Math.round(width * 2)], x - 2, y - 1, mirror);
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
      const span = Math.min(along * (0.6 + item.leafWidth * 0.4), radius * 1.2 - along * .7);
      if (along > radius || across < -1 || across > span) continue;
      const blade = leaves[Math.abs(u) > Math.abs(v) ? tint : (tint + 1) % leaves.length];
      const outline = along > radius - 1 || across < 0 || across > span - 1;
      const fold = across > (radius - along) * .7 + 1;
      mark(ctx, blade[outline ? 0 : fold ? 1 : across < 1 ? 3 : 2], x + dx, y + dy);
    }
  }
  mark(ctx, bark, x - 1, y - 1, 3, 3);
  mark(ctx, glint, x - 1, y, 3);
  mark(ctx, glint, x, y - 1, 1, 3);
  mark(ctx, '#fff5ae', x, y);
}

function mobile(ctx, item, x, y, time, tile) {
  const spread = Math.round(tile * 0.4 + item.branchSpread * 3);
  mark(ctx, bark, x - spread - 1, y, spread * 2 + 3, 3);
  mark(ctx, grain, x - spread, y, spread * 2 + 1);
  mark(ctx, glint, x - spread, y, spread);
  mark(ctx, bark, x - 1, y - 1, 3, 4);
  mark(ctx, grain, x - 1, y - 1, 2, 3);
  for (let side = -1; side <= 1; side++) {
    const base = x + spread * side;
    const sway = Math.round(Math.sin(time / 650 + side));
    const drop = side === 0 ? 6 : 3;
    mark(ctx, glint, base, y + 1, 1, 2);
    mark(ctx, bark, base, y + 3, 1, drop - 2);
    mark(ctx, '#fff5ae', base + sway, y + drop + 1);
    leaf(ctx, base + sway, y + drop + 3, side ? item.leafWidth : 1 - item.leafWidth, side < 0);
  }
}

export function drawOrnament(ctx, item, tile, time) {
  const x = Math.round((item.x + 0.5) * tile), y = Math.round((item.y + 0.8) * tile);
  const height = Math.round((item.kind === 'mobile' ? 16 : 10) + tile / 4 + item.branchSpread * 3);
  mark(ctx, 'rgba(55,73,43,0.20)', x - 4, y, 10);
  mark(ctx, 'rgba(55,73,43,0.20)', x - 2, y + 1, 6);
  mark(ctx, bark, x - 1, y - height, 3, height + 1);
  mark(ctx, grain, x, y - height + 1, 1, height - 1);
  mark(ctx, glint, x - 1, y - 7, 1, 4);
  mark(ctx, bark, x - 2, y, 5);
  mark(ctx, grain, x - 2, y - 1, 2);
  if (item.kind === 'pinwheel') pinwheel(ctx, item, x, y - height, time, tile);
  else mobile(ctx, item, x, y - height, time, tile);
  if (item.extraLeaf !== null) {
    mark(ctx, bark, x + 1, y - 5, 4);
    mark(ctx, glint, x, y - 6, 4);
    leaf(ctx, x + 4, y - 5, item.extraLeaf);
  }
}
