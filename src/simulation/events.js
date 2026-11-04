import { MAX_DIARY } from '../core/config.js';

export function recordEvent(world, type, text) {
  world.diary.push({ tick: world.tick, type, text });
  if (world.diary.length > MAX_DIARY) world.diary.splice(0, world.diary.length - MAX_DIARY);
}
