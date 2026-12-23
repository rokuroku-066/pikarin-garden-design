import { ripePlume } from '../simulation/plumes.js';
import { GLOWING } from '../simulation/living-light.js';

export function visiblePlume(cell, index, reserved) {
  return cell.plume && !reserved.has(index) && !cell.flowerGlow
    && !(cell.lightGrass?.strength >= GLOWING) && !cell.legacyGlow;
}

const gold = ['#a56b34', '#f5ba4a', '#fff196'];
const silver = ['#80729c', '#c3c7fb', '#fffaff'];
const dry = ['#94714c', '#cfab73', '#efdaa9'];

// 庭のたねと座標で株元を散らす。芽から枯れ穂まで風で動くのは先端だけ。
export function drawPlume(ctx, p, x, y, h, wind, palette) {
  const ripe = ripePlume(p);
  const [dark, body, tip] = p.age > 11 ? dry : p.kind === 'gold' ? gold : silver;
  const left = 2 + (h >>> 21 & 7), right = 11 - left;
  const top = 5 + (h >>> 24) % 7;
  const bend = Math.max(2 - left, Math.min(right - 2, wind?.dx ?? 0));
  const side = h & 1 ? 1 : -1;
  function mark(color, dx, dy, w = 1, height = 1) {
    ctx.fillStyle = color;
    ctx.fillRect(x + left + dx, y + top + dy, w, height);
  }
  mark(palette.tuft, -2, 0, 5);
  mark(palette.leavesDark, -1, -1, 3);
  for (const d of [-1, 1]) {
    const room = d < 0 ? left : right;
    const span = Math.min(room, 3 + Number(ripe && d !== side));
    const rise = d === side ? 2 : 3;
    mark(palette.tuft, d < 0 ? -span : 2, -rise + 1, span - 1, rise - 1);
    mark(palette.tuftLight, d * Math.min(room, span + d * bend), -rise);
    if (ripe) mark(palette.tuftLight, d * (span - 1), -rise);
  }
  if (p.age < 4 || p.age > 14) return;
  // 縁に近い株では短い茎にする。長い穂の脇にもう一本添える株もある。
  const maxHeight = Math.min(top - 2, 7);
  const tall = 3 + (h >>> 12 & 255) % (maxHeight - 2);
  function stalk(d, length) {
    const height = Math.max(3, length - Number(wind?.dy === 1));
    const dx = d + bend;
    mark(palette.leavesDark, d, -height + 2, 1, height - 2);
    mark(dark, dx, -height, 1, 3);
    mark(body, dx + Math.min(d, 0), -height - 1, 2, 2);
    mark(tip, dx, -height - 1);
    if (ripe) mark(tip, dx + d, -height - 2, 1, 2);
  }
  stalk(side, tall);
  if (tall >= 4 && (h & 14)) stalk(-side, tall - 1 - (h >>> 10 & 1));
}
