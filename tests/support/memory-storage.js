import { validateWorld, unsupportedVersion } from '../../src/persistence/storage.js';
import { chooseSnapshot, readSnapshot, snapshot } from '../../src/persistence/snapshots.js';

// 比較用にJSONのまま保持し、読み出すたびに別の世界を作る。
// 保存先の選択と世界の検証には実際のセッションと同じ処理を使う。
export function memoryStorage({ primary = null, backup = null } = {}) {
  return { primary, backup };
}

function saved(raw) {
  if (raw === null) return undefined;
  try {
    return snapshot(JSON.parse(raw), 1, 0);
  } catch {
    return null;
  }
}

export function loadWorld(storage) {
  const { world = null, source = null, error = null, unsupported } = chooseSnapshot({
    primary: saved(storage.primary),
    backup: saved(storage.backup),
  });
  return { world, source, error, ...(unsupported && { unsupported }) };
}

export function saveWorld(world, storage) {
  const validation = validateWorld(world);
  if (!validation.ok) return validation;
  const previous = saved(storage.primary);
  if (unsupportedVersion(previous?.world)) return { ok: false };
  if (readSnapshot(previous)) storage.backup = storage.primary;
  storage.primary = JSON.stringify(world);
  return { ok: true };
}
