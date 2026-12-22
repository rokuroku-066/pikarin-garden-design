import { hashString } from '../core/random.js';
import { gardenWind } from './dispersal.js';
import { tileAt } from './spatial.js';

const LAST_AGE = 16;
export const ripePlume = p => p.age >= 7 && p.age <= 11;

export function validPlume(tile) {
  const p = tile.plume;
  return p === undefined || (tile.terrain === 'land' && (p?.kind === 'gold' || p?.kind === 'silver')
    && Number.isInteger(p.age) && p.age >= 1 && p.age <= LAST_AGE);
}

function open(tile, kind) {
  return tile?.terrain === 'land' && tile.wear < .07 && tile.shade < .36
    && tile.grass >= .3 && tile.shallow < .12
    && tile.puddle < (kind === 'gold' ? .55 : .82) + (tile.plume ? .12 : 0);
}

function sprout(tile, kind) {
  if (open(tile, kind) && !tile.plume) tile.plume = { kind, age: 1 };
}

// 踏んだときだけ進行方向の左右へこぼれる。既にある株の色は変えない。
export function treadPlume(world, { x, y, previousX, previousY }) {
  const tile = tileAt(world, x, y);
  if (!tile.plume) return;
  const p = tile.plume;
  delete tile.plume;
  if (!ripePlume(p) || world.seasons.snow > .35) return;
  for (const sign of [-1, 1]) {
    sprout(tileAt(world, x + sign * (y - previousY), y - sign * (x - previousX)), p.kind);
  }
}

export function updatePlumes(world) {
  if (world.tick % 100) return;
  const wind = gardenWind(world);
  const salt = hashString(`${world.config.seed}:plume:${world.tick}`);
  const seeds = [];
  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i], p = tile.plume;
    if (world.seasons.snow > .35 || !open(tile, p?.kind)) {
      if (p) delete tile.plume;
      continue;
    }
    // 草原の地中に残る種からも点々と芽を出す。乾いた場所ほど金の穂が多い。
    const value = Math.imul(i ^ salt, 2654435761);
    const h = (value ^ (value >>> 16)) >>> 0;
    const x = i % world.width, y = Math.floor(i / world.width);
    if (!p) {
      if (h % 1021 === 0) {
        const kind = (h >>> 16) / 65536 < tile.moisture ? 'silver' : 'gold';
        seeds.push([tile, kind], [tileAt(world, x + (h & 1 ? 1 : -1), y), kind],
          [tileAt(world, x, y + (h & 2 ? 1 : -1)), kind]);
      }
      continue;
    }
    if (++p.age > LAST_AGE) delete tile.plume;
    if (!ripePlume(p) || !(p.age % 2) || h % 100 >= 57) continue;
    const { strength, dx, dy } = wind.at(x, y);
    const reach = strength > .32 && (h & 256) ? 2 : 1;
    const side = (h >>> 12) % 3 - 1;
    seeds.push([tileAt(world, x + dx * reach - dy * side, y + dy * reach + dx * side), p.kind]);
  }
  // 古い穂の枯れた跡も対象に含め、全地点を進めてから順に定着させる。
  for (const [tile, kind] of seeds) sprout(tile, kind);
}
