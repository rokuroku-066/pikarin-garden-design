import { restoreWorld, unsupportedVersion } from './storage.js';

const timestamp = value => Number.isSafeInteger(value) && value >= 0;

export function snapshot(world, generation, now) {
  return { generation, savedAt: now, world };
}

export function readSnapshot(saved) {
  if (!saved || !timestamp(saved.generation) || !saved.generation || !timestamp(saved.savedAt)) return null;
  return restoreWorld(saved.world).world;
}

export function chooseSnapshot({ primary, backup }) {
  if (primary === undefined && backup === undefined) return { world: null, source: null, error: null };
  const world = readSnapshot(primary);
  if (world) return { saved: primary, world, source: 'primary' };
  const fallback = readSnapshot(backup);
  const unsupported = unsupportedVersion(primary?.world);
  if (fallback) return { saved: backup, world: fallback, source: 'backup', unsupported };
  if (unsupported || unsupportedVersion(backup?.world)) {
    return { error: '対応外の版の保存があり、庭を復元できません。「保存データの管理」で対応するバックアップを復元するか、庭を削除して始めてください。' };
  }
  return { error: '主保存と予備から庭を復元できませんでした。データを書き出すか、バックアップから復元してください。' };
}
