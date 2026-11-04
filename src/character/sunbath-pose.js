import { clamp } from '../core/config.js';
import { distance, tileAt } from '../simulation/spatial.js';
import { daylight } from '../simulation/time.js';

/** 現在の条件で正味回復する日光浴だけを示す。過去の回復イベントや世界状態は作らない。 */
export function sunbathPose(world) {
  const c = world?.character;
  if (c?.action !== 'sunbathe' || c.intent !== 'sunbathe' || c.path?.length
    || !c.target || distance(c, c.target) !== 0 || !Number.isFinite(c.light)) return null;
  const tile = tileAt(world, c.x, c.y);
  if (!tile || !Number.isFinite(tile.shade)) return null;
  const sunlight = daylight(world) * (1 - tile.shade);
  // updateBodyと演算順をそろえ、満量や丸めによる増分0も光の取得として表示しない。
  const gain = clamp(c.light + (sunlight * 0.32 - 0.008), 0, 100) - c.light;
  if (!(gain > 0)) return null;
  return { weather: world.weather, gain, strength: clamp(gain / 0.312) };
}
