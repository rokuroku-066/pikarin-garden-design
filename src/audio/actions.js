import { lightSharingPose } from '../character/flower-light.js';
import { BITE_TICKS } from '../character/meal-pose.js';
import { GESTURE_TICKS } from '../character/personality.js';
import { shelterPose } from '../character/shelter-pose.js';
import { PATH_WEAR } from '../rendering/path-clover.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { NEST_WORK_TICKS } from '../simulation/nest-furnishing.js';
import { distance, tileAt } from '../simulation/spatial.js';

// actions.ogg 内の開始秒。各区間は余韻と無音を含めて1秒。
const clips = {
  grass: [0, 1, 2, 3], splash: [4, 5, 6], snow: [7, 8, 9],
  leaf: [10, 11], twig: [12, 13], chop: [14, 15], bite: [16, 17, 18],
  pluck: [19, 20], glow: [21, 22], shake: [23, 24], bedding: [25, 26],
  path: [27, 28, 29],
};

function footstep(world, point) {
  const tile = tileAt(world, point.x, point.y);
  if (world.nests.some(n => n.leaves > 0 && !distance(n, point))) return 'bedding';
  if (world.seasons.snow >= .12 && tile.shallow <= .035) return 'snow';
  if (surfaceWater(tile) > .05) return 'splash';
  if (tile.leafCover > .06) return 'bedding';
  return tile.wear > PATH_WEAR ? 'path' : 'grass';
}

// 左右の足は半マスごとに着く。連続歩行の境目では、世界はもう次のマスを指す。
function landing(before, now) {
  const moved = distance(before, now);
  if (moved > 1) return;
  if (moved === 1) {
    if (now.stepsLeft < 2) return now; // 補間しないときも一度だけ鳴らす
    if (before.stepsLeft) return before;
  } else if (before.stepsLeft > now.stepsLeft || now.extraSteps > before.extraSteps) return now;
}

function actionSound(world, previous, shaking) {
  const { character: c, tick, personality, social } = world;
  const task = social.task;
  if (task?.kind === 'play' && task.previous && task.target && c.lastDecisionTick > previous.tick) return 'glow';
  if (!c.target || c.path.length || distance(c, c.target)) return;

  // フレーム間に複数 tick 進んでも、今の動作で通過した拍を一つだけ鳴らす。
  const crossed = beat => c.actionTicks >= beat && tick - c.actionTicks + beat > previous.tick;
  switch (c.action) {
    case 'gather':
      if (crossed(6)) return c.materialKind;
      break;
    case 'build':
      if (crossed(23)) {
        if (c.carrying === 'leaf') return 'bedding';
        if (c.carrying === 'twig') return 'twig';
      }
      break;
    case 'nestWork':
      if (c.nestTask && crossed(NEST_WORK_TICKS / 2)) {
        return ['mat', 'frame'].includes(c.nestTask) ? 'twig' : 'bedding';
      }
      break;
    case 'lightFire':
      if (c.fireTarget && c.carrying === 'twig' && crossed(10)) return 'twig';
      break;
    case 'chop':
      if (c.cutTarget && !c.carrying && [6, 18, 30, 42].some(crossed)) return 'chop';
      break;
    case 'forage':
    case 'stockForage':
      if (crossed(6) && world.trees.some(t => !distance(c, t) && t.fruit >= 1)) return 'pluck';
      break;
    case 'eat':
      if (c.carrying === 'fruit' && personality.gesture?.kind !== 'fruit'
        && BITE_TICKS.some(crossed)) return 'bite';
      break;
    case 'sleep': {
      const gesture = personality.gesture;
      if (gesture?.kind !== 'pillow' || !world.nest.furnishings.pillow || distance(c, world.nest)) break;
      const taps = gesture.double ? [.25, .75] : [.5];
      for (const t of taps) {
        const contact = gesture.tick + t * GESTURE_TICKS;
        if (previous.tick < contact && contact <= tick) return 'bedding';
      }
      break;
    }
    case 'shareLight':
      if ((crossed(8) || crossed(24)) && lightSharingPose(world)) return 'glow';
      break;
    case 'shake':
    case 'shelter':
      if (!previous.shaking && shaking) return 'shake';
      break;
  }
}

// 履歴は観察画面だけに持つ。庭の乱数を使わず音の種類ごとに順に切り替える。
export function createActionSounds() {
  const next = {};
  let previous;
  return function sample(world, pose) {
    const c = world?.character;
    const before = previous;
    if (!c) {
      previous = undefined;
      return before && { stop: true };
    }
    const stepsLeft = pose?.moving ? Math.ceil(distance(c, pose) * 2) : 0;
    const extraSteps = Math.floor((pose?.extraWalk ?? 0) * 2);
    if (before?.character === c && before.tick === world.tick && before.stepsLeft === stepsLeft
      && before.extraSteps === extraSteps) return;
    const shaking = c.action === 'shake' || c.action === 'shelter' && shelterPose(world)?.kind === 'shake';
    previous = { character: c, tick: world.tick, x: c.x, y: c.y, stepsLeft, extraSteps, shaking };
    if (before?.character !== c || world.tick < before.tick) return { stop: true };
    const point = landing(before, previous);
    let kind;
    if (point) kind = footstep(world, point);
    else if (!pose?.moving && world.tick > before.tick && !distance(c, before)) {
      kind = actionSound(world, before, shaking);
    }
    if (!kind) return;
    const index = next[kind] ?? 0;
    next[kind] = (index + 1) % clips[kind].length;
    // 同じ葉でも、足や眠っている手が触れる音は敷き直す音より小さい。
    let gain = 1;
    if (kind === 'bedding') gain = point ? .58 : c.action === 'sleep' ? .32 : 1;
    return { kind, offset: clips[kind][index], gain };
  };
}
