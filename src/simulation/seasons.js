import { clamp, ENVIRONMENT_INTERVAL, MAX_FLOWERS } from '../core/config.js';
import { daylight, seasonInfo } from './time.js';
import { recordEvent, recordEventAt } from './events.js';

export const RAINBOW_TICKS = 120;
export const PRINT_TICKS = 160, LEAF_TICKS = 9;
export const WAVE_GLOW = 40;
export const RAIN_CAPACITY = 44;

export function initializeSeasons(world) {
  if (world.simulationVersion >= 57) {
    world.seasons = { precipitation: null, rainbow: null, snow: 0, runoff: 0, wave: null };
  }
}

export const isSnowing = world => world.simulationVersion >= 57 && world.weather === 'rain'
  && seasonInfo(world).key === 'winter';

export function updateSeasons(world) {
  if (!(world.simulationVersion >= 57)) return;
  const s = world.seasons;
  const wet = world.weather === 'rain';
  const snowing = wet && isSnowing(world);
  if (s.precipitation === 'rain' && world.weather === 'sunny' && daylight(world)) {
    s.rainbow = world.tick;
    recordEvent(world, 'rainbow', '雨が上がって、庭に大きな虹がかかった。');
  }
  s.precipitation = wet ? snowing ? 'snow' : 'rain' : null;
  if (s.rainbow !== null && (world.weather !== 'sunny' || world.tick - s.rainbow >= RAINBOW_TICKS
    || !daylight(world))) s.rainbow = null;
  if (s.wave && world.tick - s.wave.start >= waveDuration(s.wave.ids)) s.wave = null;
  if (world.tick % ENVIRONMENT_INTERVAL) return;
  s.runoff = clamp(s.runoff + (wet && !snowing ? 1 : -1), 0, RAIN_CAPACITY);
  if (snowing) s.snow = clamp(s.snow + .025);
  else if (s.snow) {
    const thaw = seasonInfo(world).key === 'winter' ? .001 + daylight(world) * .005 : .025;
    s.snow = clamp(s.snow - thaw);
  }
}

// 見える葉の量は地面を覆う面積。養分は addGroundMaterial が一度だけ精算する。
export function autumnLeafCover(tile, amount) {
  if (amount > 0) tile.leafCover = clamp((tile.leafCover ?? 0) + amount * 6);
}

export function fadeSeasonGround(tile, tick, autumn, rain) {
  if (tile.leafCover) {
    tile.leafCover -= (autumn ? .0005 : .012) + (rain ? .002 : 0);
    if (tile.leafCover <= 0) delete tile.leafCover;
  }
  if (tick - tile.snowStep >= PRINT_TICKS) delete tile.snowStep;
  if (tick - tile.leafStep >= LEAF_TICKS) delete tile.leafStep;
}

export function stepOnSeasonGround(world, { x, y }) {
  if (!(world.simulationVersion >= 57)) return;
  const tile = world.tiles[y * world.width + x];
  if (tile?.terrain !== 'land' || tile.stone || tile.shallow > .035) return;
  if (world.seasons.snow >= .12) tile.snowStep = world.tick;
  else if (tile.leafCover > .06) tile.leafStep = world.tick;
}

// 十分な同化量を継続して得られた木だけを大樹にする。候補は木の更新順。
export function growLandmark(world, tree, tile, assimilation, room) {
  if (!(world.simulationVersion >= 57) || tree.growth < .9 || tree.giant === 1 || tree.vitality < .8
    || tile.fertility < .56 || assimilation < .53 || room < .8) return;
  if (!tree.giant && world.trees.some(other => other.giant && Math.hypot(other.x - tree.x, other.y - tree.y) < 14)) return;
  tree.giant = clamp((tree.giant ?? 0) + assimilation * .006);
  if (tree.giant === 1) recordEventAt(world, 'landmark', '枝を大きく広げた果樹が、庭を見渡す大樹になった。',
    tree, { treeId: tree.id });
}

function canJoinWave({ flower, quality, warmth }, light) {
  const period = flower.heritage?.bloomTime;
  if (flower.phase !== 'bud' || flower.early || flower.progress < .65 || flower.vitality < .2
    || flower.reserve <= 0 || quality < .2 || warmth <= .35) return false;
  return period === 'night' ? !light : light > .2;
}

const waveDuration = ids => (ids.length - 1) * ENVIRONMENT_INTERVAL + WAVE_GLOW;

// 花だけを環境更新で進めた場合にも、開花の順番が残り続けないようにする。
export function bloomWave(world, growing, light) {
  if (!(world.simulationVersion >= 57)) return null;
  const s = world.seasons;
  if (s.wave && world.tick - s.wave.start < waveDuration(s.wave.ids)) return s.wave;
  s.wave = null;
  const ready = growing.filter(item => canJoinWave(item, light)).map(item => item.flower);
  if (ready.length < 3) return null;
  ready.sort((a, b) => b.progress - a.progress || a.id - b.id);
  for (const center of ready) {
    if (center.progress < .94) break;
    const patch = ready.filter(f => Math.abs(f.x - center.x) + Math.abs(f.y - center.y) <= 5);
    if (patch.length < 3) continue;
    patch.sort((a, b) => a.x - b.x || a.y - b.y || a.id - b.id);
    s.wave = { start: world.tick, ids: patch.map(f => f.id) };
    return s.wave;
  }
  return null;
}

export function waveAge(wave, id, tick) {
  const i = wave.ids.indexOf(id);
  return i === -1 ? undefined : tick - wave.start - i * ENVIRONMENT_INTERVAL;
}

export function applyBloomWave(wave, tick, current, light) {
  const age = waveAge(wave, current.flower.id, tick);
  if (age === undefined || age > 0 || !canJoinWave(current, light)) return false;
  if (age < 0) return true;
  current.flower.progress = 1;
  return false;
}

export function validateSeasons(world) {
  if (!(world.simulationVersion >= 57)) return true;
  const s = world.seasons;
  const unit = v => Number.isFinite(v) && v >= 0 && v <= 1;
  const recent = (tick, limit) => Number.isSafeInteger(tick) && tick >= 0 && tick <= world.tick && world.tick - tick < limit;
  if (!s || ![null, 'rain', 'snow'].includes(s.precipitation) || !unit(s.snow)
    || !Number.isInteger(s.runoff) || s.runoff < 0 || s.runoff > RAIN_CAPACITY
    || (s.rainbow !== null && !recent(s.rainbow, RAINBOW_TICKS))) return false;
  if (s.wave !== null) {
    const ids = s.wave?.ids;
    if (!Array.isArray(ids) || ids.length < 3 || ids.length > MAX_FLOWERS || new Set(ids).size !== ids.length
      || !ids.every(id => Number.isInteger(id) && id >= 0 && id < world.nextFlowerId)
      || !recent(s.wave.start, waveDuration(ids))) return false;
  }
  if (world.trees.some(t => t.giant !== undefined && (!unit(t.giant) || t.growth < .9))) return false;
  return world.tiles.every(t => (t.leafCover === undefined || t.terrain === 'land' && unit(t.leafCover))
    && (t.snowStep === undefined || t.terrain === 'land' && recent(t.snowStep, PRINT_TICKS + ENVIRONMENT_INTERVAL))
    && (t.leafStep === undefined || t.terrain === 'land' && recent(t.leafStep, LEAF_TICKS + ENVIRONMENT_INTERVAL)));
}
