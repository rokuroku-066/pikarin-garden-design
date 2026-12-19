import { drawLilyPad } from './lily-pads.js';

function line(ctx, color, x, y, length) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, length, 1);
}

function surface(ctx, px, py, tile, h, time, weather) {
  const mid = tile >> 1;
  const drift = Math.round(Math.sin(time / 2100 + (h % 17) / 3));
  const level = py + 2 + (h >>> 8) % (tile - 4);
  if (h % 3 === 0) {
    line(ctx, '#54b1c4', px + 1, level + 1, mid + 1);
    line(ctx, '#75c9d0', px + 2 + drift, level, mid);
  }
  if (weather === 'rain') {
    const phase = (time + h % 1700) % 1700;
    if (h % 6 || phase >= 1150) return;
    const radius = 1 + Math.floor(phase / 390);
    const color = phase < 780 ? '#c6ebe3' : '#93d7da';
    line(ctx, color, px + mid - radius + 1, level - 1, radius * 2 - 1);
    line(ctx, color, px + mid - radius + 1, level + 1, radius * 2 - 1);
    line(ctx, color, px + mid - radius, level, 1);
    line(ctx, color, px + mid + radius, level, 1);
  } else if (h % 7 === 0) {
    const glow = weather === 'sunny' ? '#dbfcf2' : '#a3d9db';
    line(ctx, '#90dedc', px + 1 + drift, level, mid + 2);
    line(ctx, glow, px + 2 + drift, level, 2 + (h >>> 12) % 3);
    line(ctx, '#abebdf', px + mid - drift, level + 2, 2);
  }
}

function neighbor(world, x, y) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return null;
  return world.tiles[y * world.width + x];
}

function isBank(world, x, y) {
  const cell = neighbor(world, x, y);
  return cell?.terrain === 'land' && !(cell.shallow > .035);
}

// 隣り合う二辺に陸のある出っ張りと、斜めだけに陸のある入り江を逆向きの弧でつなぐ。
function bankColor(dx, dy, diagonal, tile, grain, h, along, back, palette) {
  let distance = Math.min(dx, dy);
  // 一マスしかない池や水路でも、中央に向かうほど岸の張り出しを弱める。
  const taper = Math.min(1, Math.max(0, (tile / 2 - distance) / 2));
  if (diagonal < distance) distance = diagonal;
  else if (dx < tile && dy < tile) {
    const corner = 1 - Math.abs(dx - dy) / tile;
    distance -= tile * .33 * corner * corner * taper;
  }
  // 土の起伏と、数ドットずつ長さの違う草の縁。
  const tuft = (h >>> ((along >> 1) * 4)) & 15;
  const depth = distance * (12 / tile) - (grain * 3.6 + (tuft - 7) * .1) * taper;
  if (depth < -.8) return palette.grass[2];
  if (depth < .1) return tuft < 6 ? palette.grass[2] : palette.tuftLight;
  if (depth < 1) return tuft < 9 ? palette.tuft : palette.leaves;
  if (depth < 2) return back ? '#a5774d' : '#d3b678';
  if (depth < 3) return back ? '#428fa1' : '#87d5ce';
  if (depth < 4.5 && tuft > 6) return tuft > 13 ? '#c8f7e6' : '#8adbd7';
  return null;
}

export function drawPond(ctx, world, x, y, tile, h, time, palette, pattern, pad) {
  const px = x * tile, py = y * tile;
  ctx.fillStyle = '#61bdcf';
  ctx.fillRect(px, py, tile, tile);
  surface(ctx, px, py, tile, h, time, world.weather);
  if (!pattern) return; // 地図の余白には草岸を複製しない。
  if (pad) drawLilyPad(ctx, pad, px, py, tile, h);

  const n = isBank(world, x, y - 1), s = isBank(world, x, y + 1);
  const w = isBank(world, x - 1, y), e = isBank(world, x + 1, y);
  const nw = !w && !n && isBank(world, x - 1, y - 1), ne = !e && !n && isBank(world, x + 1, y - 1);
  const sw = !w && !s && isBank(world, x - 1, y + 1), se = !e && !s && isBank(world, x + 1, y + 1);
  if (!(n || s || w || e || nw || ne || sw || se)) return;
  for (let j = 0; j < tile; j++) {
    const top = j + .5, bottom = tile - top;
    const dy = Math.min(n ? top : tile, s ? bottom : tile);
    let color = null, start = 0;
    for (let i = 0; i < tile; i++) {
      const left = i + .5, right = tile - left;
      const dx = Math.min(w ? left : tile, e ? right : tile);
      const corner = left < right ? (top < bottom ? nw : sw) : (top < bottom ? ne : se);
      const diagonal = corner ? Math.hypot(Math.min(left, right), Math.min(top, bottom)) : tile;
      const grain = pattern.levels[(py + j) * pattern.pixelWidth + px + i] / 255;
      const next = bankColor(dx, dy, diagonal, tile, grain, h, dx < dy ? j : i, n && top === dy && top <= dx, palette);
      if (next === color) continue;
      if (color) line(ctx, color, px + start, py + j, i - start);
      color = next;
      start = i;
    }
    if (color) line(ctx, color, px + start, py + j, tile - start);
  }
}

/** 浅瀬は実際に池と接する陸だけに、水量に応じた幅で広げる。 */
export function drawShallow(ctx, world, cell, x, y, tile, time, pattern) {
  if (!(cell.shallow > .035)) return;
  const n = neighbor(world, x, y - 1)?.terrain === 'water', s = neighbor(world, x, y + 1)?.terrain === 'water';
  const w = neighbor(world, x - 1, y)?.terrain === 'water', e = neighbor(world, x + 1, y)?.terrain === 'water';
  if (!(n || s || w || e)) return;
  const px = x * tile, py = y * tile, extent = Math.max(1, Math.round(cell.shallow * tile));
  const glint = Math.floor(time / 760 + x * 3 + y) % 5;
  for (let j = 0; j < tile; j++) {
    let color = null, start = 0;
    const dy = Math.min(n ? j : tile, s ? tile - 1 - j : tile);
    for (let i = 0; i < tile; i++) {
      const distance = Math.min(dy, w ? i : tile, e ? tile - 1 - i : tile);
      const grain = pattern.levels[(py + j) * pattern.pixelWidth + px + i];
      const depth = extent - distance - (extent > 2 && grain < 102 ? 1 : 0);
      let next = null;
      if (depth === 1) next = '#bcdbb6';
      else if (depth > 1) {
        next = depth <= 2 ? '#9bdac5' : '#7dcaca';
        if (depth <= 3 && (j + glint) % 5 === 0 && i % 6 < 3) next = '#d3f5e2';
      }
      if (next === color) continue;
      if (color) line(ctx, color, px + start, py + j, i - start);
      color = next;
      start = i;
    }
    if (color) line(ctx, color, px + start, py + j, tile - start);
  }
}
