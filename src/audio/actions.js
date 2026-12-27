import { lightSharingPose } from '../character/flower-light.js';
import { shelterPose } from '../character/shelter-pose.js';
import { surfaceWater } from '../simulation/hydrology.js';
import { distance, tileAt } from '../simulation/spatial.js';

// actions.ogg 内の開始秒。各区間は余韻と無音を含めて1秒。
const clips = {
  grass: [0, 1, 2, 3], splash: [4, 5, 6], snow: [7, 8, 9],
  leaf: [10, 11], twig: [12, 13], chop: [14, 15], bite: [16, 17, 18],
  pluck: [19, 20], glow: [21, 22], shake: [23, 24], bedding: [25, 26],
};

function footstep(world, c) {
  const tile = tileAt(world, c.x, c.y);
  if (surfaceWater(tile) > .05) return 'splash';
  if (world.seasons.snow >= .12 && tile.shallow <= .035) return 'snow';
  return tile.leafCover > .06 ? 'bedding' : 'grass';
}

function actionSound(world, previous, shaking) {
  const { character: c, tick, personality, social } = world;
  // 最後の一歩で既に作業名に変わる。経路や行動名だけでは歩いたことにしない。
  const moved = distance(c, previous);
  if (moved) return moved === 1 ? footstep(world, c) : null;
  if (social.task?.kind === 'play' && c.lastDecisionTick > previous.tick) return 'glow';
  if (!c.target || c.path.length) return;

  // フレーム間に複数 tick 進んでも、今の動作で通過した拍を一つだけ鳴らす。
  const crossed = beat => c.actionTicks >= beat && tick - c.actionTicks + beat > previous.tick;
  switch (c.action) {
    case 'gather':
      if (crossed(6)) return c.materialKind;
      break;
    case 'build':
      if (crossed(8) || crossed(18)) {
        if (c.carrying === 'leaf') return 'bedding';
        if (c.carrying === 'twig') return 'twig';
      }
      break;
    case 'nestWork':
      if (c.nestTask && (crossed(8) || crossed(18))) {
        return ['mat', 'frame'].includes(c.nestTask) ? 'twig' : 'bedding';
      }
      break;
    case 'lightFire':
      if (c.carrying === 'twig' && (crossed(6) || crossed(12))) return 'twig';
      break;
    case 'chop':
      if (c.cutTarget && [6, 18, 30, 42].some(crossed)) return 'chop';
      break;
    case 'forage':
    case 'stockForage':
      if (crossed(6) && world.trees.some(t => !distance(c, t) && t.fruit >= 1)) return 'pluck';
      break;
    case 'eat':
      if (c.carrying === 'fruit' && personality.gesture?.kind !== 'fruit'
        && [6, 13, 20].some(crossed)) return 'bite';
      break;
    case 'shareLight':
      if ((crossed(8) || crossed(24)) && lightSharingPose(world)) return 'glow';
      break;
    case 'shake':
      if (crossed(2)) return 'shake';
      break;
    case 'shelter':
      if (!previous.shaking && shaking) return 'shake';
      break;
  }
}

// 履歴は観察画面だけに持つ。庭の乱数を使わず音の種類ごとに順に切り替える。
export function createActionSounds() {
  const next = {};
  let previous;
  return function sample(world) {
    const c = world?.character;
    const before = previous;
    const shaking = c?.action === 'shelter' && shelterPose(world)?.kind === 'shake';
    previous = c && { character: c, tick: world.tick, x: c.x, y: c.y, shaking };
    if (!c || before?.character !== c || world.tick < before.tick) return { stop: true };
    if (world.tick === before.tick) return;
    const kind = actionSound(world, before, shaking);
    if (!kind) return;
    const index = next[kind] ?? 0;
    next[kind] = (index + 1) % clips[kind].length;
    return { kind, offset: clips[kind][index] };
  };
}
