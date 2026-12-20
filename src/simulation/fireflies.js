import { clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { daylight, seasonInfo } from './time.js';

export const MAX_FIREFLIES = 8;
export const FIREFLY_SPEED = 0.025;
export const FIREFLY_RADIUS = 3;
export const FIREFLY_MIN_LIFETIME = 400;
export const FIREFLY_MAX_LIFETIME = 720;
export const FIREFLY_MIN_ROAM = 60;
export const FIREFLY_MAX_ROAM = 120;
export const FIREFLY_MIN_GAP = 40;
export const FIREFLY_MAX_GAP = 100;
export const FIREFLY_FADE_TICKS = 40;

const fireflyHash = (world, id, purpose) => hashString(`${world.config.seed}:firefly:${world.tick}:${id}:${purpose}`);
const duration = (world, id, purpose, low, high) => low + fireflyHash(world, id, purpose) % (high - low + 1);

function nextArrival(world) {
  return world.tick + duration(world, world.fireflyTraffic.nextId, 'gap', FIREFLY_MIN_GAP, FIREFLY_MAX_GAP);
}

/** 出現までの待ち時間は共用乱数を進めずに決める。 */
export function initializeFireflies(world) {
  world.fireflies = [];
  world.fireflyTraffic = { nextArrivalTick: 0, nextId: 0 };
  world.fireflyTraffic.nextArrivalTick = nextArrival(world);
  return world;
}

/** 睡眠や主人公の現在位置ではなく、庭の夜・天候・温度で活動を決める。 */
export function firefliesActive(world) {
  return daylight(world) === 0 && world.weather !== 'rain' && seasonInfo(world).temperature > 10;
}

function habitat(world, id) {
  const candidates = [];
  const trails = [];
  let total = 0;
  for (let index = 0; index < world.tiles.length; index++) {
    const tile = world.tiles[index];
    if (tile.terrain === 'land' && (tile.shore || (tile.grass > 0.18 && tile.moisture > 0.25))) {
      candidates.push(index);
      if (world.simulationVersion >= 55 && tile.flowerGlow) {
        const x = index % world.width, y = Math.floor(index / world.width);
        // 飛び回る途中の一瞬の位置ではなく、各蛍の生息地点から届く範囲で数える。
        let visitors = 0;
        for (const { anchor, phase } of world.fireflies) {
          if (phase === 'glow' && Math.hypot(x - anchor.x, y - anchor.y) <= FIREFLY_RADIUS) visitors++;
        }
        total += tile.flowerGlow.strength / (1 + visitors);
        trails.push({ index, total });
      }
    }
  }
  if (!candidates.length) return null;
  // 光がないときは旧版と同じ場所。光の近くに先客が増すと、普通の草地にも散る。
  const pick = fireflyHash(world, id, 'trail') / 4294967296 * (total + 2 * FIREFLY_RADIUS);
  const index = trails.find(trail => pick < trail.total)?.index
    ?? candidates[fireflyHash(world, id, 'habitat') % candidates.length];
  return { x: index % world.width, y: Math.floor(index / world.width) };
}

function roamingPoint(world, firefly) {
  const h = fireflyHash(world, firefly.id, 'destination');
  const radius = 1 + ((h >>> 8) % 201) / 100;
  const angle = (h % 16) * Math.PI / 8;
  let point;
  for (let offset = 0; offset < 8; offset++) {
    const direction = angle + offset * Math.PI / 4;
    point = { x: clamp(firefly.anchor.x + Math.cos(direction) * radius, 0, world.width - 1),
      y: clamp(firefly.anchor.y + Math.sin(direction) * radius, 0, world.height - 1) };
    if (Math.hypot(point.x - firefly.x, point.y - firefly.y) >= 0.5) break;
  }
  return point;
}

function chooseDestination(world, firefly) {
  firefly.destination = roamingPoint(world, firefly);
  firefly.roamTicks = duration(world, firefly.id, 'roam', FIREFLY_MIN_ROAM, FIREFLY_MAX_ROAM);
}

function moveFirefly(firefly) {
  const dx = firefly.destination.x - firefly.x, dy = firefly.destination.y - firefly.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= FIREFLY_SPEED) {
    firefly.x = firefly.destination.x; firefly.y = firefly.destination.y;
    return true;
  }
  firefly.x += dx / distance * FIREFLY_SPEED;
  firefly.y += dy / distance * FIREFLY_SPEED;
  return false;
}

/** 個体の移動・寿命・消灯は固定tickで保持し、読み取りや再描画では進めない。 */
export function updateFireflies(world) {
  const active = firefliesActive(world);
  const survivors = [];
  for (const firefly of world.fireflies) {
    firefly.age += 1;
    if (firefly.phase === 'glow') {
      firefly.remainingTicks -= 1;
      if (!active || firefly.remainingTicks === 0) {
        firefly.phase = 'fade';
        firefly.remainingTicks = 0;
        firefly.roamTicks = 0;
        firefly.fadeTicks = FIREFLY_FADE_TICKS;
      } else {
        const reached = moveFirefly(firefly);
        firefly.roamTicks -= 1;
        if (reached || firefly.roamTicks === 0) chooseDestination(world, firefly);
      }
    } else {
      firefly.fadeTicks -= 1;
      if (firefly.fadeTicks === 0) continue;
      moveFirefly(firefly);
    }
    survivors.push(firefly);
  }
  world.fireflies = survivors;
  if (!active || survivors.length >= MAX_FIREFLIES || world.tick < world.fireflyTraffic.nextArrivalTick) return;
  const id = world.fireflyTraffic.nextId;
  const anchor = habitat(world, id);
  if (!anchor) return;
  const firefly = { id, ...anchor, anchor, destination: null, age: 0,
    remainingTicks: duration(world, id, 'lifetime', FIREFLY_MIN_LIFETIME, FIREFLY_MAX_LIFETIME),
    roamTicks: 0, fadeTicks: 0, phase: 'glow' };
  chooseDestination(world, firefly);
  survivors.push(firefly);
  world.fireflyTraffic.nextId += 1;
  world.fireflyTraffic.nextArrivalTick = nextArrival(world);
}
