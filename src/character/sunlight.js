import { clamp } from '../core/config.js';
import { tileAt } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';

export const SUNBATH_EXPERIENCE_GAIN = 8;

/** 現在の足場で日光浴した場合の正味回復。身体更新と同じ丸めで判断と表示をそろえる。 */
export function sunbathGain(world, point = world?.character) {
  const light = world?.character?.light;
  if (!point || !Number.isFinite(light)) return 0;
  const tile = tileAt(world, point.x, point.y);
  if (!tile || !Number.isFinite(tile.shade)) return 0;
  const sunlight = daylight(world) * (1 - tile.shade);
  return clamp(light + (sunlight * 0.32 - 0.008), 0, 100) - light;
}
