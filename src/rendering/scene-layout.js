import { PIKARIN_SIZE, PIKARIN_ANCHOR } from './pikarin.js';
import { gardenViewport } from './viewport.js';
import { TICKS_PER_DAY } from '../core/config.js';

export const WORLD_MARGIN = Object.freeze({ left: 24, right: 24, top: 44, bottom: 6 });

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** 描画と同じ寸法・丸めで、現在のposeから配置用の形だけを求める。 */
export function gardenSceneLayout(world, { compact = false, pose = null, poses, actorId } = {}) {
  const width = clamp(Math.floor(finite(world?.width, 32)), 1, 256);
  const height = clamp(Math.floor(finite(world?.height, 24)), 1, 256);
  const tile = compact ? 8 : 12;
  const viewWidth = compact ? 256 : 384;
  const viewHeight = compact ? 192 : 288;
  const worldWidth = width * tile, worldHeight = height * tile;
  const offsetX = WORLD_MARGIN.left, offsetY = WORLD_MARGIN.top;
  const pixelWidth = worldWidth + offsetX + WORLD_MARGIN.right;
  const pixelHeight = worldHeight + offsetY + WORLD_MARGIN.bottom;
  const worldBounds = { left: offsetX, top: offsetY, width: worldWidth, height: worldHeight };
  const scene = { width, height, tile, viewWidth, viewHeight, worldWidth, worldHeight,
    offsetX, offsetY, pixelWidth, pixelHeight, worldBounds, characterPoint: null, characterBounds: null };
  const c = world?.character;
  if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return scene;
  const actors = world.characters ?? [{ character: c }];
  const selected = actors.find(a => a.id === actorId) ?? actors[0];
  const figures = actors.map(actor => {
    const focused = actor === selected;
    const frame = poses?.get(actor.id) ?? (focused ? pose : null);
    const position = frame ?? (actors.length === 1 ? c : actor.character);
    const age = actor.ageTicks ?? 2 * TICKS_PER_DAY;
    const scale = Math.min(1, 0.55 + age / (2 * TICKS_PER_DAY) * 0.45);
    const point = { x: Math.round((position.x + 0.5) * tile), y: Math.round((position.y + 0.8) * tile) };
    return { id: actor.id, focused, pose: frame, position, scale, point };
  });
  for (const figure of figures) {
    const { point, scale } = figure;
    // 寝床で休むときは隣のマスの子も含め、少し横に並べる。表示とタップでこの配置を共用する。
    const together = figures.filter(other => Math.abs(other.position.x - figure.position.x) <= 1
      && Math.abs(other.position.y - figure.position.y) <= 1)
      .sort((a, b) => a.position.x - b.position.x || a.id - b.id);
    const shift = (together.indexOf(figure) - (together.length - 1) / 2) * Math.min(26, 90 / together.length);
    if (shift) point.x = clamp(point.x + Math.round(shift), 0, worldWidth);
    figure.bounds = { left: point.x + offsetX - PIKARIN_ANCHOR.x * scale,
      top: point.y + offsetY - (PIKARIN_ANCHOR.y + 1) * scale,
      width: PIKARIN_SIZE * scale, height: (PIKARIN_SIZE + 2) * scale };
    if (figure.focused) {
      scene.characterPoint = point;
      scene.characterBounds = figure.bounds;
    }
  }
  if (world.characters) scene.figures = figures.sort((a, b) => Number(a.focused) - Number(b.focused)
    || a.position.y - b.position.y || a.id - b.id);
  return scene;
}

/** CSS配置を同じframeのCanvas座標へ戻す。端の部分画素は丸めない。 */
export function gardenSceneViewport(layout, viewportWidth, viewportHeight, camera = {}) {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)
    || viewportWidth <= 0 || viewportHeight <= 0) return null;
  const width = Math.max(1, viewportWidth - (camera.right ?? 0));
  const height = Math.max(1, viewportHeight - (camera.bottom ?? 0));
  const target = camera.center ? {
    left: layout.offsetX + (camera.center.x + 0.5) * layout.tile,
    top: layout.offsetY + (camera.center.y + 0.5) * layout.tile,
    width: 0, height: 0,
  } : layout.characterBounds;
  const placement = gardenViewport(layout.pixelWidth, layout.pixelHeight, width, height,
    target, { width: layout.viewWidth, height: layout.viewHeight });
  if (camera.overview) {
    const space = Math.max(1, height - 200);
    const fit = Math.min((width - 12) / layout.pixelWidth, space / layout.pixelHeight);
    const scale = Math.max(0.1, fit);
    placement.width = layout.pixelWidth * scale;
    placement.height = layout.pixelHeight * scale;
    placement.left = Math.round((width - placement.width) / 2);
    placement.top = Math.round((height - placement.height) / 2);
  }
  const scale = placement.width / layout.pixelWidth;
  const visibleBounds = {
    left: clamp(-placement.left / scale, 0, layout.pixelWidth),
    top: clamp(-placement.top / scale, 0, layout.pixelHeight),
    right: clamp((viewportWidth - placement.left) / scale, 0, layout.pixelWidth),
    bottom: clamp((viewportHeight - placement.top) / scale, 0, layout.pixelHeight),
  };
  return { placement, visibleBounds };
}

/** CSSの実寸から描画中の庭へ戻す。地図外の余白は最寄りのマスへ丸めない。 */
export function gardenPoint(layout, rect, clientX, clientY) {
  const px = (clientX - rect.left) * layout.pixelWidth / rect.width;
  const py = (clientY - rect.top) * layout.pixelHeight / rect.height;
  const x = Math.floor((px - layout.offsetX) / layout.tile);
  const y = Math.floor((py - layout.offsetY) / layout.tile);
  const contains = bounds => bounds && px >= bounds.left && px < bounds.left + bounds.width
    && py >= bounds.top && py < bounds.top + bounds.height;
  const hits = layout.figures?.filter(figure => contains(figure.bounds)).reverse();
  const actor = hits ? hits.length > 0 : contains(layout.characterBounds);
  const tile = x >= 0 && x < layout.width && y >= 0 && y < layout.height ? { x, y } : null;
  return { px: px - layout.offsetX, py: py - layout.offsetY, tile, actor,
    ...(hits?.length ? { actorIds: hits.map(figure => figure.id) } : {}) };
}
