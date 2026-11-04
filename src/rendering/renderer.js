import { drawPikarin, PIKARIN_SIZE, PIKARIN_ANCHOR } from './pikarin.js';

const PALETTE = Object.freeze({
  grass: ['#95b574', '#9cbb78', '#a2be79', '#a5c17e', '#aac580'],
  dry: ['#a9b778', '#b0bc7a', '#b4bd7c', '#b6be7d', '#bdc383'],
  tuft: '#7e9f5e', tuftLight: '#b9ce87', soil: '#c7b586', soilLight: '#d8c49a',
  water: '#79b6ba', deep: '#6ca9b0', waterLight: '#c2ded3', bank: '#b8bb8a',
  trunk: '#786b45', trunkLight: '#a18a54', leavesDark: '#557d50',
  leaves: '#6c965b', leavesLight: '#87ad6b', leavesTop: '#a4c27a',
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// 描画専用の座標ハッシュ。シミュレーションの乱数や状態には触れない。
function hash(x, y, seed = 0) {
  let value = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

function seedNumber(seed) {
  let result = 2166136261;
  for (const letter of String(seed ?? 'pikarin')) result = Math.imul(result ^ letter.charCodeAt(0), 16777619);
  return result >>> 0;
}

function groundPatch(x, y, seed) {
  const gx = Math.floor(x / 6), gy = Math.floor(y / 5);
  const sx = (x % 6) / 6, sy = (y % 5) / 5;
  const tx = sx * sx * (3 - 2 * sx), ty = sy * sy * (3 - 2 * sy);
  const value = (px, py) => (hash(px, py, seed) % 1000) / 1000;
  const top = value(gx, gy) * (1 - tx) + value(gx + 1, gy) * tx;
  const bottom = value(gx, gy + 1) * (1 - tx) + value(gx + 1, gy + 1) * tx;
  return Math.min(4, Math.floor((top * (1 - ty) + bottom * ty) * 5));
}

function rect(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
}

/** 曲線も1pxの水平線に展開して、アンチエイリアスを作らない。 */
function ellipse(ctx, color, cx, cy, rx, ry) {
  cx = Math.round(cx); cy = Math.round(cy);
  rx = Math.max(1, Math.round(rx)); ry = Math.max(1, Math.round(ry));
  ctx.fillStyle = color;
  for (let y = -ry; y <= ry; y += 1) {
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
    ctx.fillRect(cx - half, cy + y, half * 2 + 1, 1);
  }
}

function shadow(ctx, x, y, width, height) {
  ellipse(ctx, 'rgba(57,83,48,0.13)', x, y, width, height);
}

function flower(ctx, x, y, tint) {
  rect(ctx, '#6c8f54', x, y + 1, 1, 3);
  rect(ctx, tint, x - 1, y - 1, 3, 1);
  rect(ctx, tint, x - 2, y, 5, 1);
  rect(ctx, tint, x - 1, y + 1, 3, 1);
  rect(ctx, '#e2b86b', x, y);
}

function drawGround(ctx, world, tile, width, height, seed, visualTime) {
  const landAt = (x, y) => world.tiles?.[y * width + x];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = landAt(x, y) ?? {};
      const px = x * tile, py = y * tile;
      const h = hash(x, y, seed);
      if (cell.terrain === 'water') {
        rect(ctx, PALETTE.water, px, py, tile, tile);
        // 規則的な全面の点描を避け、まとまった暗部と少数の反射だけを置く。
        if (h % 5 === 0) rect(ctx, PALETTE.deep, px, py + tile - 3, tile, 3);
        const shore = [[0, -1], [-1, 0], [1, 0], [0, 1]];
        for (const [dx, dy] of shore) {
          if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
          if (landAt(x + dx, y + dy)?.terrain === 'water') continue;
          if (dy === -1) rect(ctx, PALETTE.bank, px, py, tile, 2);
          if (dy === 1) rect(ctx, PALETTE.bank, px, py + tile - 2, tile, 2);
          if (dx === -1) rect(ctx, PALETTE.bank, px, py, 2, tile);
          if (dx === 1) rect(ctx, PALETTE.bank, px + tile - 2, py, 2, tile);
        }
        const phase = Math.floor(visualTime / 850 + h % 4) % 4;
        if (h % 6 === 0) {
          rect(ctx, PALETTE.waterLight, px + 2, py + 3 + (phase === 2 ? 1 : 0), tile - 5, 1);
          if (tile > 8) rect(ctx, '#a7cfc9', px + 4, py + 7, 3, 1);
        }
        continue;
      }

      const dry = finite(cell.moisture, 0.5) < 0.25;
      const palette = dry ? PALETTE.dry : PALETTE.grass;
      const patch = groundPatch(x, y, seed);
      rect(ctx, palette[patch], px, py, tile, tile);
      const grass = clamp(finite(cell.grass, 0.7), 0, 1);
      const wear = clamp(finite(cell.wear), 0, 1);
      if (wear > 0.14 || grass < 0.18) {
        const radius = Math.round(tile * (0.22 + Math.max(wear, 1 - grass) * 0.3));
        ellipse(ctx, PALETTE.soil, px + tile / 2, py + tile / 2, radius, Math.max(2, radius - 1));
        // 通行の残る隣接セルへ道の芯をつなぐ。
        if (wear > 0.2) {
          for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
            const next = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height ? landAt(x + dx, y + dy) : null;
            if (next?.terrain !== 'water' && finite(next?.wear) > 0.2) {
              // 自セル内だけを塗り、後続セルの地面に道を消されないようにする。
              const startX = dx < 0 ? px : dx > 0 ? px + tile / 2 : px + tile / 2 - 2;
              const startY = dy < 0 ? py : dy > 0 ? py + tile / 2 : py + tile / 2 - 2;
              rect(ctx, PALETTE.soil, startX, startY, dx ? tile / 2 : 4, dy ? tile / 2 : 4);
            }
          }
        }
        if (h % 4 === 0) rect(ctx, PALETTE.soilLight, px + 4, py + 5, 2, 1);
      }

      if (grass > 0.32 && wear < 0.65 && h % 3 === 0) {
        const tx = px + 2 + h % Math.max(2, tile - 4);
        const ty = py + 3 + (h >>> 6) % Math.max(2, tile - 5);
        const tall = grass > 0.72 ? 3 : 2;
        rect(ctx, PALETTE.tuft, tx, ty, 1, tall);
        rect(ctx, PALETTE.tuft, tx - 2, ty + 1, 1, tall - 1);
        rect(ctx, PALETTE.tuftLight, tx + 2, ty + 1, 1, tall - 1);
        if (grass > 0.65 && finite(cell.fertility, 0.5) > 0.55 && h % 31 === 0) {
          flower(ctx, px + tile / 2, py + tile / 2, h % 2 ? '#f5e9bf' : '#e9c6b0');
        }
      }
      if (h % 79 === 0 && wear < 0.2) {
        ellipse(ctx, '#9aab83', px + 4, py + tile - 3, 3, 2);
        rect(ctx, '#c1c8a4', px + 3, py + tile - 5, 2, 1);
      }
    }
  }
}

function drawNest(ctx, nest, tile) {
  if (!nest || !Number.isFinite(nest.x) || !Number.isFinite(nest.y)) return;
  const x = Math.round((nest.x + 0.5) * tile), y = Math.round((nest.y + 0.7) * tile);
  ellipse(ctx, '#8e9a5f', x, y, 14, 6);
  ellipse(ctx, '#c1b77d', x, y - 1, 11, 4);
  ellipse(ctx, '#d4c893', x, y - 1, 7, 2);
  for (let i = 0; i < 9; i += 1) {
    const h = hash(i, nest.y, nest.x);
    const lx = x - 12 + h % 25, ly = y - 3 + (h >>> 6) % 7;
    rect(ctx, i % 2 ? '#718c54' : '#a4ad68', lx, ly, 4, 2);
    rect(ctx, '#b3bd76', lx + 1, ly, 2, 1);
  }
}

function treeGeometry(tree, tile) {
  const growth = clamp(finite(tree.growth, 1), 0, 1);
  const unit = tile / 12;
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const height = Math.round((12 + growth * (27 + shape % 7)) * unit);
  const width = Math.round((7 + growth * (13 + (shape >>> 4) % 5)) * unit);
  return {
    x: Math.round((tree.x + 0.5) * tile),
    y: Math.round((tree.y + 0.7) * tile),
    growth, height, width,
  };
}

function drawTree(ctx, tree, tile, characterPoint) {
  if (!Number.isFinite(tree.x) || !Number.isFinite(tree.y)) return;
  const { x, y, growth, height, width } = treeGeometry(tree, tile);
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const trunkWidth = growth > 0.6 ? 3 : 2;
  rect(ctx, PALETTE.trunk, x - 1, y - height + 4, trunkWidth, height - 3);
  rect(ctx, PALETTE.trunkLight, x, y - height + 5, 1, height - 7);
  rect(ctx, PALETTE.trunk, x - 3, y, 7, 1);
  const leafY = y - height + Math.round(width * 0.55);
  const lean = ((shape >>> 12) % 5) - 2;
  const occludes = characterPoint && characterPoint.y < y + 4 && characterPoint.y > y - height - 4
    && Math.abs(characterPoint.x - x) < width + PIKARIN_SIZE / 2;
  // 遮る樹冠のみ薄くする。保存状態や木の成長には関与しない。
  if (occludes) ctx.globalAlpha = 0.42;
  ellipse(ctx, PALETTE.leavesDark, x, leafY + 4, width, Math.round(width * 0.67));
  ellipse(ctx, PALETTE.leaves, x - Math.round(width * 0.34), leafY, Math.round(width * 0.7), Math.round(width * 0.65));
  ellipse(ctx, PALETTE.leavesLight, x + Math.round(width * 0.22) + lean, leafY - 3, Math.round(width * 0.72), Math.round(width * 0.65));
  ellipse(ctx, PALETTE.leavesTop, x - Math.round(width * 0.25) + lean, leafY - Math.round(width * 0.42), Math.round(width * 0.55), Math.round(width * 0.34));
  // 固定shapeから枝先・葉のまとまりを得る。成長しても配置を再抽選しない。
  for (let i = 0; i < 6; i += 1) {
    const h = hash(i, 7, shape);
    const lx = x + Math.round(((h % 100) / 100 - 0.5) * width * 1.5);
    const ly = leafY + Math.round((((h >>> 8) % 100) / 100 - 0.5) * width * 0.9);
    rect(ctx, i % 2 ? '#98b974' : '#608951', lx, ly, growth > 0.55 ? 3 : 2, 1);
    if (i < Math.min(6, Math.max(0, finite(tree.fruit)))) {
      rect(ctx, '#985c3e', lx + 1, ly + 2, 3, 3);
      rect(ctx, '#e3a46b', lx + 1, ly + 2, 2, 2);
      rect(ctx, '#f3c68c', lx + 1, ly + 2, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}

function drawAtmosphere(ctx, world, width, height, seed, visualTime, characterPoint) {
  const phase = ((finite(world.tick) % 2400) / 2400 + 0.25) % 1;
  const daylight = Math.sin((phase - 0.25) * Math.PI * 2);
  const night = clamp(-daylight * 0.42, 0, 0.42);
  if (night > 0) rect(ctx, `rgba(32,49,72,${night.toFixed(3)})`, 0, 0, width, height);
  if (daylight > 0 && daylight < 0.25) rect(ctx, 'rgba(244,195,126,0.09)', 0, 0, width, height);
  if (world.weather === 'cloudy') rect(ctx, 'rgba(78,103,109,0.07)', 0, 0, width, height);
  if (world.weather === 'rain') {
    rect(ctx, 'rgba(66,103,112,0.12)', 0, 0, width, height);
    for (let i = 0; i < 36; i += 1) {
      const h = hash(i, 17, seed);
      const x = (h % width + Math.floor(visualTime / 100)) % width;
      const y = ((h >>> 8) % height + Math.floor(visualTime / 35)) % height;
      rect(ctx, 'rgba(221,237,225,0.6)', x, y, 1, 3);
      rect(ctx, 'rgba(221,237,225,0.4)', x - 1, y + 3, 1, 2);
    }
  }
  if (characterPoint && night > 0.12 && finite(world.character?.light) > 20) {
    const { x, y } = characterPoint;
    // 点滅は装飾のみ。光の回復・消耗は世界側の状態を読む。
    for (let i = 0; i < 4; i += 1) {
      const h = hash(i, 11, seed);
      if ((Math.floor(visualTime / 900) + i) % 4 === 0) continue;
      rect(ctx, '#eee8a1', x - 19 + h % 39, y - 31 + (h >>> 8) % 29, 1, 1);
    }
  }
}

/** CanvasのCSS整数倍はUIが担当する。内部解像度は世界計算と独立。 */
export function createRenderer(canvas, { compact = false } = {}) {
  if (!canvas?.getContext) throw new TypeError('描画先のCanvasが必要です。');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2Dを利用できません。');
  const pixelWidth = compact ? 256 : 384;
  const pixelHeight = compact ? 192 : 288;
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  ctx.imageSmoothingEnabled = false;
  if (canvas.style) canvas.style.imageRendering = 'pixelated';

  function render(world, visualTime = 0) {
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    rect(ctx, PALETTE.grass[0], 0, 0, pixelWidth, pixelHeight);
    if (!world || !Array.isArray(world.tiles)) return;
    const width = clamp(Math.floor(finite(world.width, 32)), 1, 256);
    const height = clamp(Math.floor(finite(world.height, 24)), 1, 256);
    const tile = Math.max(1, Math.floor(Math.min(pixelWidth / width, pixelHeight / height)));
    const seed = seedNumber(world.config?.seed);
    const time = Math.max(0, finite(visualTime));
    drawGround(ctx, world, tile, width, height, seed, time);

    const trees = Array.isArray(world.trees) ? world.trees.filter(Boolean) : [];
    for (const tree of trees) {
      if (!Number.isFinite(tree.x) || !Number.isFinite(tree.y)) continue;
      const geometry = treeGeometry(tree, tile);
      shadow(ctx, geometry.x + 3, geometry.y + 1, geometry.width, Math.max(2, Math.round(geometry.width * 0.3)));
    }
    drawNest(ctx, world.nest, tile);
    for (const seedling of Array.isArray(world.seeds) ? world.seeds : []) {
      if (!seedling || !Number.isFinite(seedling.x) || !Number.isFinite(seedling.y)) continue;
      const x = Math.round((seedling.x + 0.5) * tile), y = Math.round((seedling.y + 0.7) * tile);
      rect(ctx, '#9b7e4e', x, y, 2, 1);
      rect(ctx, '#d2b37a', x, y - 1, 1, 1);
    }

    const character = world.character;
    const characterPoint = character && Number.isFinite(character.x) && Number.isFinite(character.y)
      ? {
        x: clamp(Math.round((character.x + 0.5) * tile), PIKARIN_ANCHOR.x, pixelWidth - (PIKARIN_SIZE - PIKARIN_ANCHOR.x)),
        y: clamp(Math.round((character.y + 0.8) * tile), PIKARIN_ANCHOR.y + 1, pixelHeight - (PIKARIN_SIZE - PIKARIN_ANCHOR.y)),
      } : null;
    if (characterPoint) shadow(ctx, characterPoint.x, characterPoint.y - 1, 15, 3);

    const objects = trees.map((tree, index) => ({ kind: 'tree', y: finite(tree.y) + 0.7, tree, index }));
    if (characterPoint) objects.push({ kind: 'character', y: character.y + 0.8, index: -1 });
    objects.sort((a, b) => a.y - b.y || a.index - b.index);
    for (const object of objects) {
      if (object.kind === 'tree') drawTree(ctx, object.tree, tile, characterPoint);
      else drawPikarin(ctx, characterPoint.x, characterPoint.y, {
        facing: character.facing,
        action: character.action,
        carrying: character.carrying,
        visualTime: time,
      });
    }
    drawAtmosphere(ctx, world, pixelWidth, pixelHeight, seed, time, characterPoint);
    // 描画を画面端へずらした場合も、世界上の位置は一切変えない。
  }

  return Object.freeze({ render, width: pixelWidth, height: pixelHeight });
}
