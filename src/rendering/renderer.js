import { drawPikarin, PIKARIN_SIZE, PIKARIN_ANCHOR } from './pikarin.js';
import { TICKS_PER_DAY } from '../core/config.js';

const PALETTE = Object.freeze({
  grass: ['#95b574', '#9cbb78', '#a2be79', '#a5c17e', '#aac580'],
  dry: ['#a9b778', '#b0bc7a', '#b4bd7c', '#b6be7d', '#bdc383'],
  shaded: ['#8da575', '#95ad79', '#9bb37d', '#a0b781', '#a5bc84'],
  tuft: '#7e9f5e', tuftLight: '#b9ce87', soil: '#c7b586', soilLight: '#d8c49a',
  water: '#79b6ba', deep: '#6ca9b0', waterLight: '#c2ded3', bank: '#b8bb8a', bankShade: '#8faaa0',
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

// 小さな変位だけをゆっくり渡す。根元と個体の形は動かさない。
function breeze(visualTime, offset, rainy = false) {
  return Math.round(Math.sin(visualTime / (rainy ? 1600 : 2400) + offset) * 0.8);
}

function ripple(ctx, x, y, radius, color) {
  rect(ctx, color, x - radius + 1, y - 1, Math.max(1, radius * 2 - 1), 1);
  rect(ctx, color, x - radius + 1, y + 1, Math.max(1, radius * 2 - 1), 1);
  rect(ctx, color, x - radius, y);
  rect(ctx, color, x + radius, y);
}

function pathWidth(wear, tile) {
  return clamp(Math.round(tile * (0.06 + wear * 0.27)) * 2 + 1, 1, Math.max(1, tile - 2));
}

function grassClump(ctx, x, rootY, amount, fertility, tile, sway, dry, shaded) {
  const count = amount > 0.58 ? 3 : amount > 0.34 ? 2 : 1;
  const maximum = clamp(Math.round(tile / 3), 2, 4);
  const height = clamp(1 + Math.floor(amount * maximum), 1, maximum);
  const color = dry ? '#929f65' : shaded ? '#738d61' : PALETTE.tuft;
  for (let blade = 0; blade < count; blade += 1) {
    const bx = x + [0, -2, 2][blade];
    const tall = Math.max(1, height - (blade ? 1 : 0));
    const top = rootY - tall + 1;
    if (tall > 1) rect(ctx, color, bx, top + 1, 1, tall - 1);
    const tip = blade === 2 && amount > 0.58 && fertility > 0.6 ? PALETTE.tuftLight : color;
    rect(ctx, tip, bx + (tall > 1 ? sway : 0), top);
  }
}

function drawGround(ctx, world, tile, width, height, seed, visualTime) {
  const landAt = (x, y) => x >= 0 && x < width && y >= 0 && y < height ? world.tiles?.[y * width + x] : null;
  const raining = world.weather === 'rain';
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = landAt(x, y) ?? {};
      const px = x * tile, py = y * tile;
      const h = hash(x, y, seed);
      if (cell.terrain === 'water') {
        rect(ctx, PALETTE.water, px, py, tile, tile);
        // 規則的な全面の点描を避け、まとまった暗部と少数の反射だけを置く。
        if (groundPatch(x + 9, y + 7, seed) < 2) rect(ctx, '#73b0b6', px, py, tile, tile);
        if (h % 7 === 0) rect(ctx, PALETTE.deep, px + 2, py + tile - 3, tile - 4, 1);
        const shore = [[0, -1], [-1, 0], [1, 0], [0, 1]];
        for (const [dx, dy] of shore) {
          if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
          if (landAt(x + dx, y + dy)?.terrain === 'water') continue;
          if (dy === -1) {
            rect(ctx, PALETTE.bankShade, px, py, tile, 3);
            rect(ctx, PALETTE.bank, px, py, tile, 1);
          }
          if (dy === 1) {
            rect(ctx, PALETTE.bankShade, px, py + tile - 3, tile, 3);
            rect(ctx, PALETTE.bank, px, py + tile - 1, tile, 1);
          }
          if (dx === -1) {
            rect(ctx, PALETTE.bankShade, px, py, 3, tile);
            rect(ctx, PALETTE.bank, px, py, 1, tile);
          }
          if (dx === 1) {
            rect(ctx, PALETTE.bankShade, px + tile - 3, py, 3, tile);
            rect(ctx, PALETTE.bank, px + tile - 1, py, 1, tile);
          }
        }
        const drift = breeze(visualTime, (h % 17) / 3);
        if (!raining && h % 8 === 0) {
          const reflection = world.weather === 'sunny' ? PALETTE.waterLight : '#a6ccca';
          rect(ctx, reflection, px + 3 + drift, py + 4, tile - 6, 1);
          if (tile > 8) rect(ctx, '#a7cfc9', px + 4 - drift, py + 7, 3, 1);
        }
        if (raining && h % 7 === 0) {
          const phase = (visualTime + h % 1700) % 1700;
          if (phase < 1150) ripple(ctx, px + Math.floor(tile / 2), py + Math.floor(tile / 2),
            1 + Math.floor(phase / 390), phase < 780 ? '#b4d4cf' : '#94c1c2');
        }
        continue;
      }

      const moisture = clamp(finite(cell.moisture, 0.5), 0, 1);
      const dry = moisture < 0.25;
      const shaded = moisture > 0.45 && finite(cell.shade) > 0.35;
      const palette = dry ? PALETTE.dry : shaded ? PALETTE.shaded : PALETTE.grass;
      const patch = groundPatch(x, y, seed);
      rect(ctx, palette[patch], px, py, tile, tile);
      const grass = clamp(finite(cell.grass, 0.7), 0, 1);
      const wear = clamp(finite(cell.wear), 0, 1);
      const fertility = clamp(finite(cell.fertility, 0.5), 0, 1);
      const soil = shaded ? '#b8b18a' : PALETTE.soil;
      const centerX = px + Math.floor(tile / 2), centerY = py + Math.floor(tile / 2);
      const hasPath = wear > 0.14;
      if (hasPath) {
        const core = pathWidth(wear, tile), radius = Math.floor(core / 2);
        if (core < 3) rect(ctx, soil, centerX, centerY);
        else ellipse(ctx, soil, centerX, centerY, radius, radius);
        // 境目は両セルの細い方へそろえ、描画順で接続が切れないようにする。
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const next = landAt(x + dx, y + dy);
          if (next?.terrain === 'land' && finite(next.wear) > 0.14) {
            const joining = Math.min(core, pathWidth(clamp(finite(next.wear), 0, 1), tile));
            const half = Math.floor(joining / 2);
            const startX = dx < 0 ? px : dx > 0 ? centerX : centerX - half;
            const startY = dy < 0 ? py : dy > 0 ? centerY : centerY - half;
            rect(ctx, soil, startX, startY, dx ? (dx < 0 ? centerX - px + 1 : px + tile - centerX) : joining,
              dy ? (dy < 0 ? centerY - py + 1 : py + tile - centerY) : joining);
          }
        }
        if (wear < 0.6 && grass > 0.22 && tile >= 6) {
          // 回復する葉は固定した隅から戻す。道の芯には描かない。
          const edgeX = px + (h % 2 ? 2 : tile - 3);
          const edgeY = py + ((h >>> 3) % 2 ? 2 : tile - 2);
          const edgeHeight = grass > 0.45 ? 2 : 1;
          rect(ctx, dry ? '#929f65' : PALETTE.tuft, edgeX, edgeY - edgeHeight + 1, 1, edgeHeight);
          rect(ctx, dry ? '#929f65' : PALETTE.tuft, edgeX + (h % 2 ? -1 : 1), edgeY);
        }
      } else if (grass < 0.18) {
        const radius = clamp(Math.round(tile * (0.2 + (0.18 - grass) * 0.8)), 1, Math.max(1, Math.floor(tile / 2) - 1));
        ellipse(ctx, shaded ? '#a7aa7c' : '#b6b782', centerX, centerY, radius, Math.max(1, radius - 1));
      }

      // 固定した広い群落の中に草をまとめる。本数と背丈は実際の草量だけで決める。
      const meadowPatch = groundPatch(x + 17, y + 11, seed);
      if (!hasPath && grass > 0.18 && h % (meadowPatch >= 3 ? 3 : 5) === 0 && tile >= 6) {
        const tx = px + 3 + h % Math.max(1, tile - 6);
        const rootY = py + 3 + (h >>> 6) % Math.max(1, tile - 4);
        const sway = breeze(visualTime, x * 0.35 + y * 0.18, raining);
        grassClump(ctx, tx, rootY, grass, fertility, tile, sway, dry, shaded);
        if (grass > 0.65 && fertility > 0.55 && h % 31 === 0) {
          flower(ctx, px + tile / 2, py + tile / 2, h % 2 ? '#f5e9bf' : '#e9c6b0');
        }
      }
      // 岸に接する草だけを小さな群落にする。水の外へ新しい地形は作らない。
      if (h % 4 === 0 && wear < 0.3) {
        const besideWater = [[0, 1], [1, 0], [-1, 0], [0, -1]]
          .find(([dx, dy]) => landAt(x + dx, y + dy)?.terrain === 'water');
        if (besideWater) {
          const [dx, dy] = besideWater;
          const rx = px + Math.round(tile / 2) + dx * Math.floor(tile / 3);
          const ry = py + Math.round(tile / 2) + dy * Math.floor(tile / 3);
          const sway = breeze(visualTime, x * 0.35 + y * 0.18, raining);
          rect(ctx, '#769766', rx, ry - 3, 1, 5);
          rect(ctx, '#769766', rx - 2, ry - 1, 1, 3);
          rect(ctx, '#b7c58a', rx + 2, ry - 2, 1, 4);
          rect(ctx, '#769766', rx + sway, ry - 4);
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
  const vitality = clamp(finite(tree.vitality, 1), 0, 1);
  const unit = tile / 12;
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const height = Math.round((12 + growth * (27 + shape % 7)) * unit);
  const width = Math.round((7 + growth * (13 + (shape >>> 4) % 5)) * unit);
  return {
    x: Math.round((tree.x + 0.5) * tile),
    y: Math.round((tree.y + 0.7) * tile),
    growth, vitality, height, width,
    leafWidth: Math.max(3, Math.round(width * (0.66 + vitality * 0.34))),
  };
}

function canopyOverlaps(tree, tile, point) {
  if (!point) return false;
  const { x, y, height, width, leafWidth } = treeGeometry(tree, tile);
  const leafY = y - height + Math.round(width * 0.55);
  return Math.abs(point.x - x) < leafWidth + PIKARIN_SIZE / 2
    && point.y > leafY - leafWidth && point.y - PIKARIN_ANCHOR.y < leafY + leafWidth * 0.7 + 4;
}

function drawTree(ctx, tree, tile, visualTime, rainy, canopyAlpha = 1) {
  if (!Number.isFinite(tree.x) || !Number.isFinite(tree.y)) return;
  const { x, y, growth, vitality, height, width, leafWidth } = treeGeometry(tree, tile);
  const shape = finite(tree.shape, hash(tree.x, tree.y)) >>> 0;
  const trunkWidth = growth > 0.6 ? 3 : 2;
  rect(ctx, PALETTE.trunk, x - 1, y - height + 4, trunkWidth, height - 3);
  rect(ctx, PALETTE.trunkLight, x, y - height + 5, 1, height - 7);
  rect(ctx, PALETTE.trunk, x - 3, y, 7, 1);
  const leafY = y - height + Math.round(width * 0.55);
  const lean = ((shape >>> 12) % 5) - 2;
  const sway = growth > 0.2 ? breeze(visualTime, (shape % 101) / 17, rainy) : 0;
  const crownX = x + sway;
  const fading = vitality < 0.42;
  // 各樹冠は複数の塊を重ねる。多重の樹冠でも主役が読める濃さを上限にする。
  ctx.save();
  ctx.globalAlpha = canopyAlpha;
  ellipse(ctx, fading ? '#7c8455' : PALETTE.leavesDark, crownX, leafY + 4, leafWidth, Math.round(leafWidth * 0.67));
  ellipse(ctx, fading ? '#929b60' : PALETTE.leaves, crownX - Math.round(leafWidth * 0.34), leafY, Math.round(leafWidth * 0.7), Math.round(leafWidth * 0.65));
  ellipse(ctx, fading ? '#abb373' : PALETTE.leavesLight, crownX + Math.round(leafWidth * 0.22) + lean, leafY - 3, Math.round(leafWidth * 0.72), Math.round(leafWidth * 0.65));
  ellipse(ctx, fading ? '#bdc18a' : PALETTE.leavesTop, crownX - Math.round(leafWidth * 0.25) + lean, leafY - Math.round(leafWidth * 0.42), Math.round(leafWidth * 0.55), Math.round(leafWidth * 0.34));
  // 固定shapeから枝先・葉のまとまりを得る。成長しても配置を再抽選しない。
  for (let i = 0; i < 6; i += 1) {
    const h = hash(i, 7, shape);
    const lx = crownX + Math.round(((h % 100) / 100 - 0.5) * leafWidth * 1.5);
    const ly = leafY + Math.round((((h >>> 8) % 100) / 100 - 0.5) * leafWidth * 0.9);
    if (i < 3 + vitality * 3) rect(ctx, fading ? '#a4a66b' : i % 2 ? '#98b974' : '#608951', lx, ly, growth > 0.55 ? 3 : 2, 1);
    if (i < Math.min(6, Math.max(0, finite(tree.fruit)))) {
      rect(ctx, '#985c3e', lx + 1, ly + 2, 3, 3);
      rect(ctx, '#e3a46b', lx + 1, ly + 2, 2, 2);
      rect(ctx, '#f3c68c', lx + 1, ly + 2, 1, 1);
    }
  }
  ctx.restore();
}

function drawAtmosphere(ctx, world, width, height, seed, visualTime, characterPoint, action) {
  const hour = ((finite(world.tick) % TICKS_PER_DAY) / TICKS_PER_DAY * 24 + 6) % 24;
  const darkness = hour < 6 ? clamp((6 - hour) / 2, 0, 1) : clamp((hour - 18) / 2, 0, 1);
  const night = darkness * 0.42;
  if (night > 0) rect(ctx, `rgba(28,46,76,${night.toFixed(3)})`, 0, 0, width, height);
  const sunset = clamp(1 - Math.abs(hour - 18) / 2.5, 0, 1);
  const sunrise = clamp(1 - Math.abs(hour - 6.5) / 1.5, 0, 1);
  const warmth = (sunset * 0.16 + sunrise * 0.06) * (world.weather === 'sunny' ? 1 : 0.35);
  if (warmth > 0) rect(ctx, `rgba(239,172,99,${warmth.toFixed(3)})`, 0, 0, width, height);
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
  const sunbathing = action === 'sunbathe' && world.weather === 'sunny' && hour >= 6 && hour < 20;
  if (characterPoint && ((night > 0.12 && finite(world.character?.light) > 20) || sunbathing)) {
    const { x, y } = characterPoint;
    // 点滅は装飾のみ。光の回復・消耗は世界側の状態を読む。
    for (let i = 0; i < 3; i += 1) {
      const h = hash(i, 11, seed);
      const phase = (visualTime + h % 4700) % 4700;
      if (phase > 3600) continue;
      const px = x + (i % 2 ? -1 : 1) * (22 + h % 6);
      const py = y - 9 - (h >>> 8) % 19 - Math.floor(phase / 700);
      const tint = sunbathing ? '#f6e9ae' : '#e7e4ab';
      rect(ctx, tint, px, py);
      if (sunbathing && phase > 1400 && phase < 2100) {
        rect(ctx, tint, px - 1, py, 3, 1);
        rect(ctx, tint, px, py - 1, 1, 3);
      }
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

  function render(world, visualTime = 0, pose = null) {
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
      shadow(ctx, geometry.x + 3, geometry.y + 1, geometry.leafWidth, Math.max(2, Math.round(geometry.leafWidth * 0.3)));
    }
    drawNest(ctx, world.nest, tile);
    for (const seedling of Array.isArray(world.seeds) ? world.seeds : []) {
      if (!seedling || !Number.isFinite(seedling.x) || !Number.isFinite(seedling.y)) continue;
      const x = Math.round((seedling.x + 0.5) * tile), y = Math.round((seedling.y + 0.7) * tile);
      rect(ctx, '#9b7e4e', x, y, 2, 1);
      rect(ctx, '#d2b37a', x, y - 1, 1, 1);
    }

    const character = world.character;
    const position = pose ?? character;
    const action = pose?.moving ? (character.carrying ? 'carry' : 'walk') : character?.action;
    const characterPoint = character && Number.isFinite(character.x) && Number.isFinite(character.y)
      ? {
        x: clamp(Math.round((position.x + 0.5) * tile), PIKARIN_ANCHOR.x, pixelWidth - (PIKARIN_SIZE - PIKARIN_ANCHOR.x)),
        y: clamp(Math.round((position.y + 0.8) * tile), PIKARIN_ANCHOR.y + 1, pixelHeight - (PIKARIN_SIZE - PIKARIN_ANCHOR.y)),
      } : null;
    if (characterPoint) shadow(ctx, characterPoint.x, characterPoint.y - 1, 15, 3);

    const objects = trees.map((tree, index) => ({ kind: 'tree', y: finite(tree.y) + 0.7, tree, index }));
    if (characterPoint) objects.push({ kind: 'character', y: position.y + 0.8, index: -1 });
    objects.sort((a, b) => a.y - b.y || a.index - b.index);
    const obscuring = new Set(objects.filter(object => object.kind === 'tree' && characterPoint
      && object.y > position.y + 0.8 && canopyOverlaps(object.tree, tile, characterPoint)).map(object => object.tree));
    const canopyAlpha = 1 - Math.pow(0.68, 1 / Math.max(1, obscuring.size * 4));
    for (const object of objects) {
      if (object.kind === 'tree') drawTree(ctx, object.tree, tile, time, world.weather === 'rain', obscuring.has(object.tree) ? canopyAlpha : 1);
      else drawPikarin(ctx, characterPoint.x, characterPoint.y, {
        facing: character.facing,
        action,
        moving: pose?.moving,
        carrying: character.carrying,
        visualTime: time,
      });
    }
    drawAtmosphere(ctx, world, pixelWidth, pixelHeight, seed, time, characterPoint, action);
    // 描画を画面端へずらした場合も、世界上の位置は一切変えない。
    return { characterBounds: characterPoint ? {
      left: characterPoint.x - PIKARIN_ANCHOR.x,
      top: characterPoint.y - PIKARIN_ANCHOR.y - 1,
      width: PIKARIN_SIZE, height: PIKARIN_SIZE + 2,
    } : null };
  }

  return Object.freeze({ render, width: pixelWidth, height: pixelHeight });
}
