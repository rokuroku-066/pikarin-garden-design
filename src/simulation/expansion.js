import { WIDTH, HEIGHT, LEGACY_WIDTH, LEGACY_HEIGHT, clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { isWalkable, reachableIndices, tileAt } from './spatial.js';

function addedGround(config, x, y) {
  const value = field => hashString(`${config.seed}:expansion:${x}:${y}:${field}`) / 4294967296;
  const richness = { sparse: 0.35, balanced: 0.6, lush: 0.85 }[config.richness];
  const fertility = clamp(richness * (0.65 + value('fertility') * 0.55));
  const moisture = clamp({ mild: 0.48, dry: 0.3, wet: 0.65 }[config.climate] + value('moisture') * 0.12);
  return { terrain: 'land', grass: fertility * (0.4 + value('grass') * 0.5), moisture,
    fertility, wear: 0, visits: 0, shade: 0, shore: false,
    puddle: 0, footprints: 0, litter: 0, twigs: 0 };
}

/** 旧地域をそのまま残して右と下へ草地を加える。版の更新は呼出元で行う。 */
export function expandWorld(world) {
  if (world.width === WIDTH && world.height === HEIGHT) return world;
  if (world.width !== LEGACY_WIDTH || world.height !== LEGACY_HEIGHT
    || !Array.isArray(world.tiles) || world.tiles.length !== LEGACY_WIDTH * LEGACY_HEIGHT) {
    throw new Error('地図を拡張できません。旧地図のサイズが不正です。');
  }
  const boundary = isWalkable(world, world.nest.x, world.nest.y)
    && [...reachableIndices(world, world.nest)].some(index => index % LEGACY_WIDTH === LEGACY_WIDTH - 1
      || Math.floor(index / LEGACY_WIDTH) === LEGACY_HEIGHT - 1);
  if (!boundary) throw new Error('地図を拡張できません。追加の草地へつながる東・南の陸地がありません。');

  const tiles = new Array(WIDTH * HEIGHT);
  const added = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (x < LEGACY_WIDTH && y < LEGACY_HEIGHT) {
        tiles[y * WIDTH + x] = world.tiles[y * LEGACY_WIDTH + x];
      } else {
        tiles[y * WIDTH + x] = addedGround(world.config, x, y);
        added.push({ x, y });
      }
    }
  }
  // 旧セルの岸・木陰・履歴は再計算しない。追加した陸地だけ既存の池に接する。
  const expanded = { width: WIDTH, height: HEIGHT, tiles };
  for (const { x, y } of added) {
    tiles[y * WIDTH + x].shore = [[0, -1], [1, 0], [0, 1], [-1, 0]]
      .some(([dx, dy]) => tileAt(expanded, x + dx, y + dy)?.terrain === 'water');
  }
  // 接続確認と生成を終えてから差し替え、失敗時に元の状態を残す。
  Object.assign(world, expanded);
  return world;
}
