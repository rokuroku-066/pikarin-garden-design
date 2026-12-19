import { RESPONSE_TICKS } from './social.js';

export function pettingPose(world, still) {
  const { character, social, treasures, personality } = world;
  if (social?.response?.kind !== 'pet' || character.carrying || social.fruit || social.seed || social.packed
    || treasures?.viewing || treasures?.carrying || personality?.gesture
    || !['explore', 'rest', 'shelter', 'sunbathe', 'inspect', 'social'].includes(character.action)
    || (social.task && social.task.kind !== 'stroll')) return null;
  const remaining = social.response.until - world.tick;
  if (remaining < 1 || remaining > RESPONSE_TICKS) return null;

  // 生まれ持った社交性を最初の一回分として、一緒に過ごした日の記録と平均する。
  const sociality = (world.actor ?? world.characters?.[0])?.traits.sociality ?? 0.5;
  const { play, gift, care } = social.history;
  const days = play.days + gift.days + care.days;
  const ease = (sociality + days) / (1 + days);
  const progress = (RESPONSE_TICKS - remaining) / (RESPONSE_TICKS - 1);
  return {
    // 最初の照れと最後の笑顔は全員に残す。
    smile: still || remaining <= 1 + Math.round(ease * (RESPONSE_TICKS - 2)),
    lift: still ? 1 : 4 * progress * (1 - progress),
    rise: Math.round(6 * character.light / 100 * (still ? 1 : progress)),
  };
}
