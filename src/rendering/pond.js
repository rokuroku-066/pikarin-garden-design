import { drawFish, pondFish, FISH_WIDTH, FISH_HEIGHT } from './fish.js';
import { drawLilyPad } from './lily-pads.js';
import { drawMoonWater } from './moonlight.js';
import { hash } from './pixels.js';
import { drawPondRipples } from './rain-ripples.js';
import { isSnowing } from '../simulation/seasons.js';

const WATER = '#61bdcf';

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
  if (weather !== 'rain' && h % 7 === 0) {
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
  const depth = distance - (grain * 3.6 + (tuft - 7) * .1) * taper;
  if (depth < -.8) return palette.grass[2];
  if (depth < .1) return tuft < 6 ? palette.grass[2] : palette.tuftLight;
  if (depth < 1) return tuft < 9 ? palette.tuft : palette.leaves;
  if (depth < 2) return back ? '#a5774d' : '#d3b678';
  if (depth < 3) return back ? '#428fa1' : '#87d5ce';
  if (depth < 4.5 && tuft > 6) return tuft > 13 ? '#c8f7e6' : '#8adbd7';
  return null;
}

// 足元から手前へ映す。すれ違いの補正やしぐさが本体とずれないよう、同じ描画関数を使う。
// 水面の下地と月を先に置き、重なる子の姿を残したまま、あとから岸・浮き葉・雨粒で覆う。
export function drawPondReflections(ctx, world, scene, drawings, wind, time, scratch, moon, seed) {
  const { tile, width, height, figures = [] } = scene;
  let reflected;
  function waterBase(x, y) {
    const index = y * width + x;
    reflected ??= new Set();
    if (reflected.has(index)) return;
    ctx.fillStyle = WATER;
    ctx.fillRect(x * tile, y * tile, tile, tile);
    if (moon) drawMoonWater(ctx, moon, x * tile, y * tile, tile, hash(x, y, seed), time);
    reflected.add(index);
  }
  // 小魚の泳ぐマスにも下地を一度だけ置く。水面に映る姿は魚より手前。
  if (!moon) for (const fish of pondFish(world, tile, seed, time)) {
    for (let y = Math.floor(fish.y / tile); y * tile < fish.y + FISH_HEIGHT; y++) {
      for (let x = Math.floor(fish.x / tile); x * tile < fish.x + FISH_WIDTH; x++) waterBase(x, y);
    }
    drawFish(ctx, fish);
  }
  for (const [i, { point, bounds }] of figures.entries()) {
    const radius = Math.ceil(bounds.width / 2) + 4;
    const size = Math.ceil(bounds.height);
    const rows = Math.ceil(size * .75);
    const left = Math.max(0, Math.floor((point.x - radius) / tile));
    const right = Math.min(width, Math.ceil((point.x + radius) / tile));
    const bottom = Math.min(height, Math.ceil((point.y + rows) / tile));
    let onWater = false;
    for (let y = Math.max(0, Math.floor(point.y / tile)); y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const index = y * width + x;
        if (world.tiles[index]?.terrain !== 'water') continue;
        if (!onWater) {
          ctx.save();
          ctx.beginPath();
          onWater = true;
        }
        ctx.rect(x * tile, y * tile, tile, tile);
        waterBase(x, y);
      }
    }
    if (!onWater) continue;
    ctx.clip();
    const ink = scratch(radius * 2, size);
    ink.clearRect(0, 0, radius * 2, size);
    drawings[i].drawCharacter(ink, radius - point.x, size - point.y);
    const rainy = world.weather === 'rain' && !isSnowing(world);
    const gust = wind?.gust(point.x / tile, point.y / tile) ?? 0;
    for (let row = 0; row < rows; row++) {
      const distance = row / rows;
      const phase = (point.y + row) / 3 + time / (rainy ? 360 : 600);
      const wave = wind ? Math.sin(phase) + Math.cos(phase * 2.5) / 2 : 0;
      const shift = Math.round(wave * distance * (1 + gust + Number(rainy)));
      // 波の山だけ地の水色を透かし、遠くの輪郭からほどけるようにする。
      ctx.globalAlpha = (rainy ? .34 : .55) * (1 - distance ** 3) / (1 + Math.max(0, wave) ** 2 * distance);
      ctx.drawImage(ink.canvas, 0, size - 1 - Math.floor(distance * size), radius * 2, 1,
        point.x - radius + shift, point.y + row, radius * 2, 1);
    }
    ctx.restore();
  }
  return reflected;
}

export function drawPond(ctx, world, x, y, tile, h, time, palette, pattern, pad, reflected, moon) {
  const px = x * tile, py = y * tile;
  if (!reflected?.has(y * world.width + x)) {
    ctx.fillStyle = WATER;
    ctx.fillRect(px, py, tile, tile);
  }
  surface(ctx, px, py, tile, h, time, world.weather);
  if (!pattern) return; // 地図の余白には草岸を複製しない。
  if (moon && !reflected?.has(y * world.width + x)) drawMoonWater(ctx, moon, px, py, tile, h, time);
  if (world.weather === 'rain' && !isSnowing(world)) drawPondRipples(ctx, world, x, y, tile, time, pattern.seed);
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

/** 長雨では水没した低地からも隣へ広げる。岸の外では水の涸れた向きから引く。 */
export function drawShallow(ctx, world, cell, x, y, tile, time, pattern) {
  if (!(cell.shallow > .035)) return;
  const flood = world.seasons?.runoff > 20;
  const connected = cell => cell?.terrain === 'water' || flood && cell?.shallow >= .6;
  const n = connected(neighbor(world, x, y - 1)), s = connected(neighbor(world, x, y + 1));
  const w = connected(neighbor(world, x - 1, y)), e = connected(neighbor(world, x + 1, y));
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
        next = depth <= 2 ? '#9bdac5' : flood && depth >= 4 ? WATER : '#7dcaca';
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
