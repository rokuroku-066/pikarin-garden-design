import { PIKARIN_SIZE, PIKARIN_ANCHOR } from './pikarin.js';
import { gardenViewport } from './viewport.js';

export const WORLD_MARGIN = Object.freeze({ left: 24, right: 24, top: 44, bottom: 6 });

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** 描画と同じ寸法・丸めで、現在のposeから配置用の形だけを求める。 */
export function gardenSceneLayout(world, { compact = false, pose = null } = {}) {
  const width = clamp(Math.floor(finite(world?.width, 32)), 1, 256);
  const height = clamp(Math.floor(finite(world?.height, 24)), 1, 256);
  const tile = compact ? 8 : 12;
  const viewWidth = compact ? 256 : 384;
  const viewHeight = compact ? 192 : 288;
  const worldWidth = width * tile, worldHeight = height * tile;
  const offsetX = WORLD_MARGIN.left, offsetY = WORLD_MARGIN.top;
  const pixelWidth = worldWidth + offsetX + WORLD_MARGIN.right;
  const pixelHeight = worldHeight + offsetY + WORLD_MARGIN.bottom;
  const character = world?.character;
  const position = pose ?? character;
  const characterPoint = character && Number.isFinite(character.x) && Number.isFinite(character.y)
    ? { x: Math.round((position.x + 0.5) * tile), y: Math.round((position.y + 0.8) * tile) } : null;
  const worldBounds = { left: offsetX, top: offsetY, width: worldWidth, height: worldHeight };
  const characterBounds = characterPoint ? {
    left: characterPoint.x + offsetX - PIKARIN_ANCHOR.x,
    top: characterPoint.y + offsetY - PIKARIN_ANCHOR.y - 1,
    width: PIKARIN_SIZE, height: PIKARIN_SIZE + 2,
  } : null;
  return { width, height, tile, viewWidth, viewHeight, worldWidth, worldHeight,
    offsetX, offsetY, pixelWidth, pixelHeight, worldBounds, characterPoint, characterBounds };
}

/** CSS配置を同じframeのCanvas座標へ戻す。端の部分画素は丸めない。 */
export function gardenSceneViewport(layout, viewportWidth, viewportHeight) {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)
    || viewportWidth <= 0 || viewportHeight <= 0) return null;
  const placement = gardenViewport(layout.pixelWidth, layout.pixelHeight, viewportWidth, viewportHeight,
    layout.characterBounds, { width: layout.viewWidth, height: layout.viewHeight });
  const scale = placement.width / layout.pixelWidth;
  const visibleBounds = {
    left: clamp(-placement.left / scale, 0, layout.pixelWidth),
    top: clamp(-placement.top / scale, 0, layout.pixelHeight),
    right: clamp((viewportWidth - placement.left) / scale, 0, layout.pixelWidth),
    bottom: clamp((viewportHeight - placement.top) / scale, 0, layout.pixelHeight),
  };
  return { placement, visibleBounds };
}
