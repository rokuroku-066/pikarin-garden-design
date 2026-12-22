import { TICKS_PER_DAY, clamp } from '../core/config.js';
import { mixColor } from '../core/color.js';
import { recordEventAt } from './events.js';
import { validColor, validStrength } from './flower-glow.js';
import { surfaceWater } from './hydrology.js';
import { distance, neighbors, tileAt } from './spatial.js';
import { dayInfo } from './time.js';

const GROWTH_INTERVAL = 200;
export const GLOWING = 0.35;

export function leaveLegacy(world, actor, flower) {
  if (world.simulationVersion < 64 || !flower) return;
  const c = actor.character;
  tileAt(world, c.x, c.y).legacyGlow = { id: actor.id, color: flower.color, strength: 1 };
  recordEventAt(world, 'legacy-glow', actor.id + '号の好きだった花の色が、土に残った。', c);
}

// 種の形成時だけ参照する。既に芽を出した株の形質は書き換えない。
export function soilLights(world, roots, lights) {
  for (const p of roots) {
    const { legacyGlow, lightGrass } = tileAt(world, p.x, p.y);
    if (legacyGlow) lights.push(legacyGlow);
    if (lightGrass?.strength >= GLOWING) lights.push({ color: lightGrass.color, strength: lightGrass.strength / 4 });
  }
}

export function growTrail(world, c) {
  if (dayInfo(world).phase !== '夜') return;
  const tile = tileAt(world, c.x, c.y);
  if (surfaceWater(tile) >= 0.25) return;
  // まだ光らない芽も、次に通る夜まで色を蓄える。隣へ広がるにはそこを歩く必要がある。
  const old = tile.lightGrass;
  const source = tile.flowerGlow ?? tile.legacyGlow ?? old ?? neighbors(world, c.x, c.y)
    .map(p => tileAt(world, p.x, p.y).lightGrass).find(g => g?.strength >= GLOWING);
  if (!source) return;
  const color = old ? mixColor(old.color, source.color, 0.25) : source.color;
  const strength = clamp((old?.strength ?? 0) + 0.23 + tile.grass * 0.05);
  tile.lightGrass = { color, strength };
  if (strength >= GLOWING && (old?.strength ?? 0) < GLOWING) {
    recordEventAt(world, 'light-grass', '夜に通った道で、草の先が光りはじめた。', c);
  }
}

export function fadeLivingLight(world) {
  if (world.tick % GROWTH_INTERVAL) return;
  const days = GROWTH_INTERVAL / TICKS_PER_DAY;
  for (const tile of world.tiles) {
    if (tile.legacyGlow && (tile.legacyGlow.strength -= days / 48) <= 0) delete tile.legacyGlow;
    if (tile.lightGrass) {
      tile.lightGrass.strength -= days * (0.045 + surfaceWater(tile) * 0.14);
      if (tile.lightGrass.strength <= 0) delete tile.lightGrass;
    }
  }
}

export function validLivingLight(world) {
  const valid = glow => validColor(glow?.color) && validStrength(glow.strength);
  return world.tiles.every((tile, index) => {
    if (tile.lightGrass !== undefined && (tile.terrain !== 'land' || !valid(tile.lightGrass))) return false;
    const glow = tile.legacyGlow;
    if (glow === undefined) return true;
    if (tile.terrain !== 'land' || !valid(glow)) return false;
    const actor = world.population.history.find(a => a.id === glow.id);
    return actor?.favoriteFlower?.color === glow.color
      && !distance(actor, { x: index % world.width, y: Math.floor(index / world.width) });
  });
}
