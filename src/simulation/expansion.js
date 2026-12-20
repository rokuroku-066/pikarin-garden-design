import { WIDTH, HEIGHT, PREVIOUS_WIDTH, PREVIOUS_HEIGHT, INITIAL_WIDTH, INITIAL_HEIGHT, clamp } from '../core/config.js';
import { hashString } from '../core/random.js';
import { birdExitX } from './birds.js';
import { BUTTERFLY_MARGIN } from './pollinators.js';
import { isWalkable, reachableIndices, tileAt } from './spatial.js';

function addedGround(config, x, y) {
  const value = field => hashString(`${config.seed}:expansion:${x}:${y}:${field}`) / 4294967296;
  const richness = { sparse: 0.35, balanced: 0.6, lush: 0.85 }[config.richness];
  const fertility = clamp(richness * (0.65 + value('fertility') * 0.55));
  const moisture = clamp({ mild: 0.48, dry: 0.3, wet: 0.65 }[config.climate] + value('moisture') * 0.12);
  return { terrain: 'land', grass: fertility * (0.4 + value('grass') * 0.5), moisture,
    fertility, wear: 0, visits: 0, shade: 0, shore: false,
    puddle: 0, footprints: 0, litter: 0, twigs: 0,
    materialTraits: { leafWidth: .5, branchSpread: .5 }, shallow: 0 };
}

export const previousMap = world => world.width === PREVIOUS_WIDTH && world.height === PREVIOUS_HEIGHT;

// 退出中の小鳥は新しい幅の近い側へ、蝶は今向かっている側の外縁へ飛ぶ。
function extendExits(world, expanded) {
  const bird = world.bird;
  if (bird?.phase === 'leave') {
    expanded.bird = { ...bird, target: { x: birdExitX(expanded, bird.x), y: bird.y } };
  }
  expanded.butterflies = world.butterflies.map(butterfly => {
    if (butterfly.phase !== 'leave') return butterfly;
    const destination = { ...butterfly.destination };
    if (destination.x === world.width - 1 + BUTTERFLY_MARGIN) destination.x += WIDTH - world.width;
    if (destination.y === world.height - 1 + BUTTERFLY_MARGIN) destination.y += HEIGHT - world.height;
    return { ...butterfly, destination };
  });
}

/** 初期領域または保存済みの庭の右と下へ、座標とたねから決まる草地を加える。 */
export function expandWorld(world) {
  const { width, height } = world;
  if (width === WIDTH && height === HEIGHT) return world;
  const saved = previousMap(world);
  if ((!saved && (width !== INITIAL_WIDTH || height !== INITIAL_HEIGHT))
    || !Array.isArray(world.tiles) || world.tiles.length !== width * height) {
    throw new Error('地図を拡張できません。元の地図のサイズが不正です。');
  }
  const boundary = isWalkable(world, world.nest.x, world.nest.y)
    && [...reachableIndices(world, world.nest)].some(index => index % width === width - 1
      || Math.floor(index / width) === height - 1);
  if (!boundary) throw new Error('地図を拡張できません。追加の草地へつながる東・南の陸地がありません。');

  const tiles = new Array(WIDTH * HEIGHT);
  const added = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (x < width && y < height) {
        tiles[y * WIDTH + x] = world.tiles[y * width + x];
      } else {
        tiles[y * WIDTH + x] = addedGround(world.config, x, y);
        added.push({ x, y });
      }
    }
  }
  // 元の岸・木陰・履歴は再計算しない。追加した陸地だけ既存の池に接する。
  const expanded = { width: WIDTH, height: HEIGHT, tiles };
  for (const { x, y } of added) {
    tiles[y * WIDTH + x].shore = [[0, -1], [1, 0], [0, 1], [-1, 0]]
      .some(([dx, dy]) => tileAt(expanded, x + dx, y + dy)?.terrain === 'water');
  }
  if (saved) {
    extendExits(world, expanded);
    // 実行前に再保存しても、予約時に庭の外だった隣のマスには課金しない。
    if (world.progress.queue.some(({ op }) => op.area)) {
      const queue = world.progress.queue.map(item => item.op.area
        ? { ...item, op: { ...item.op, limitToPreviousMap: true } } : item);
      expanded.progress = { ...world.progress, queue };
    }
  }
  // 接続確認と生成を終えてから差し替え、失敗時に元の状態を残す。
  Object.assign(world, expanded);
  return world;
}
