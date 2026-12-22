import { ripePlume } from '../simulation/plumes.js';
import { GLOWING } from '../simulation/living-light.js';

export function visiblePlume(cell, index, reserved) {
  return cell.plume && !reserved.has(index) && !cell.flowerGlow
    && !(cell.lightGrass?.strength >= GLOWING) && !cell.legacyGlow;
}

const gold = ['#a56b34', '#f5ba4a', '#fff196'];
const silver = ['#80729c', '#c3c7fb', '#fffaff'];
const dry = ['#94714c', '#cfab73', '#efdaa9'];

// 根元を固定し、同じ株の中でも風を受ける穂先だけを一段ずらす。
export function drawPlume(ctx, p, x, y, h, wind, palette) {
  const ripe = ripePlume(p);
  const [dark, body, tip] = p.age > 11 ? dry : p.kind === 'gold' ? gold : silver;
  const bend = wind?.dx ?? 0;
  const rootY = y + 9 + (h >>> 6) % 3;
  const rootX = x + 4 + (h >>> 12) % 4;
  const side = h & 1 ? 1 : -1;
  function mark(color, dx, dy, w = 1, height = 1) {
    ctx.fillStyle = color;
    ctx.fillRect(rootX + dx, rootY + dy, w, height);
  }
  if (ripe) {
    mark(palette.tuft, -4, -2, 8, 2);
    mark(palette.tuftLight, -4, -3, 3);
    mark(palette.tuftLight, 1, -2, 3);
  }
  mark(palette.tuft, -3, 0, 6);
  mark(palette.leavesDark, -1, -1, 3);
  for (const d of [-1, 1]) {
    mark(palette.tuft, d * 2, -2, 1, 2);
    mark(palette.tuftLight, d * 3 + bend, -3);
  }
  if (p.age < 4 || p.age > 14) return;
  for (const d of [side, -side]) {
    const tall = d === side;
    const height = (ripe ? 5 : 4) + Number(tall) * (1 + (h >>> 10 & 1)) - (wind?.dy === 1 ? 1 : 0);
    const dx = d + bend;
    mark(palette.leavesDark, d, -height + 2, 1, height - 2);
    mark(dark, dx, -height, 1, 3);
    mark(body, dx + Math.min(d, 0), -height - 1, 2, 2);
    mark(tip, dx, -height - 1);
    if (ripe) {
      mark(body, dx + d, -height - 2, 1, 3);
      mark(tip, dx + d + bend, -height - 2);
      mark(tip, dx + d, -height - 1);
    }
  }
}
