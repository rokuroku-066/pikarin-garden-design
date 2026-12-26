import { TICK_MS } from '../core/config.js';

/** 世界の位置は変えず、確定した隣接セル間だけを描画用に補間する。 */
export function createCharacterMotion() {
  let state = null;
  function reset() { state = null; }
  function sample(world, now, reducedMotion = false, c = world.character) {
    const position = { x: c.x, y: c.y };
    const previous = state;
    if (!previous || previous.world !== world || world.tick < previous.tick || reducedMotion) {
      state = { world, tick: world.tick, from: position, to: position, at: now, elapsed: 0, duration: 0 };
      return { ...position, moving: false, facing: c.facing };
    }
    if (c.x !== previous.to.x || c.y !== previous.to.y) {
      const adjacent = Math.abs(c.x - previous.to.x) + Math.abs(c.y - previous.to.y) === 1;
      // 中断中に複数セル進んだ場合は、未観測の経路を直線で横断しない。
      state = { world, tick: world.tick, from: adjacent ? previous.to : position, to: position,
        at: now, elapsed: 0, duration: adjacent ? (c.moveCooldown + 1) * TICK_MS : 0 };
    }
    state.tick = world.tick;
    // 倍速の切り替えは直前のコマからの経過分だけに適用する。
    state.elapsed += Math.max(0, now - state.at) * world.config.speed;
    state.at = now;
    const progress = state.duration ? Math.min(1, state.elapsed / state.duration) : 1;
    const moving = progress < 1;
    // 世界が到着後の対象へ向いても、補間中は実際に歩く区間の方向を保つ。
    const facing = moving ? state.to.x > state.from.x ? 'right' : state.to.x < state.from.x ? 'left'
      : state.to.y > state.from.y ? 'front' : 'back' : c.facing;
    return { x: state.from.x + (state.to.x - state.from.x) * progress,
      y: state.from.y + (state.to.y - state.from.y) * progress, moving, facing };
  }
  return { sample, reset };
}

// 追従の切替で他の子の補間を失わない。死亡した子の状態は次のフレームで外す。
export function createGardenMotion() {
  const motions = new Map();
  function sample(world, now, reducedMotion) {
    const poses = new Map();
    for (const actor of world.characters) {
      if (!motions.has(actor.id)) motions.set(actor.id, createCharacterMotion());
      poses.set(actor.id, motions.get(actor.id).sample(world, now, reducedMotion, actor.character));
    }
    for (const id of motions.keys()) if (!poses.has(id)) motions.delete(id);
    return poses;
  }
  return { sample, reset: () => motions.clear() };
}
