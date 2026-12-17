import { SAVE_VERSION, SIMULATION_VERSION } from '../core/config.js';
import { grantAbsence } from '../progression/garden.js';
import { BACKUP_KEY, SAVE_KEY, loadWorld, resetWorld, upgradeGarden, validateLegacyWorld, validateWorld } from './storage.js';
import { createWriter, openGardenDatabase, readSnapshots, requested, transact } from './database.js';
import { decodeBackup, encodeBackup, migrateWorld } from './backup.js';

const UNAVAILABLE = 'ブラウザの保存領域を利用できません。';
const READ_ONLY = '別のタブで庭を開いているため、閲覧専用です。';
const FAILED = '保存できませんでした。ブラウザの保存容量や保存の許可を確認してください。';

const timestamp = value => Number.isSafeInteger(value) && value >= 0;
const blooms = world => world.flowers.filter(flower => flower.phase === 'bloom').length;

export function absenceLight(saved, now) {
  const start = Math.max(saved.awayAt ?? saved.savedAt, saved.paidThrough);
  const elapsed = Math.min(12 * 3600000, Math.max(0, now - start));
  return Math.floor(elapsed * (20 + saved.flowers) / 36000000);
}

function snapshot(world, generation, now, paidThrough, away) {
  return { generation, savedAt: now, awayAt: away ? now : null, paidThrough, flowers: blooms(world), world };
}

function readSnapshot(saved) {
  if (!(saved && timestamp(saved.generation) && saved.generation > 0
    && timestamp(saved.savedAt) && timestamp(saved.paidThrough)
    && (saved.awayAt === null || saved.awayAt === saved.savedAt))) return null;
  const world = upgradeGarden(saved.world);
  return validateWorld(world).ok && saved.flowers === blooms(world) ? world : null;
}

function readLegacy() {
  try {
    const loaded = loadWorld(window.localStorage, validateLegacyWorld);
    if (loaded.world) return { world: migrateWorld(loaded.world), source: loaded.source, migrated: true };
    return loaded;
  } catch (error) {
    return { error: error.name === 'SecurityError' ? UNAVAILABLE : error.message };
  }
}

function chooseSnapshot({ primary, backup }) {
  if (primary === undefined && backup === undefined) return readLegacy();
  const world = readSnapshot(primary);
  if (world) return { saved: primary, world, source: 'primary', migrated: world !== primary.world };
  const newer = primary?.world?.version > SAVE_VERSION || primary?.world?.simulationVersion > SIMULATION_VERSION;
  const fallback = readSnapshot(backup);
  if (fallback) return { saved: backup, world: fallback, source: 'backup', newer, migrated: fallback !== backup.world };
  return { error: '主保存と予備から庭を復元できませんでした。データを書き出すか、バックアップから復元してください。' };
}

export function createGardenSession({ onNotice = () => {}, onReadOnly = () => {} } = {}) {
  let database;
  let writer;
  let readOnly = false;
  let latest;
  let pendingAbsence = 0;
  let away = false;
  let retired = false;
  let photosFull = false;
  let lastOperation = Promise.resolve();

  // 通常保存と離席保存、復帰を同じ順序で実行する。保存する内容は受付時に複製する。
  function queue(operation) {
    const result = lastOperation.then(operation);
    lastOperation = result.catch(() => {});
    return result;
  }

  function setReadOnly(value) {
    if (readOnly === value) return;
    readOnly = value;
    onReadOnly(value);
  }

  async function load() {
    return chooseSnapshot(await transact(database, ['worlds'], 'readonly', readSnapshots));
  }

  function copyForSave(world) {
    const copy = structuredClone(world);
    grantAbsence(copy, pendingAbsence);
    return copy;
  }

  // 支給済み区間と残高が確定するまで、操作に使える残高には加えない。
  function applyCommittedAbsence(world) {
    grantAbsence(world, pendingAbsence);
    pendingAbsence = 0;
  }

  async function storeWorld(world, now, leaving) {
    const generation = latest?.generation ?? 0;
    const through = Math.max(latest?.paidThrough ?? 0, latest?.savedAt ?? 0, now);
    const next = snapshot(world, generation + 1, now, through, leaving);
    await transact(database, ['worlds'], 'readwrite', async store => {
      // pagehide 後には読み取り結果の通知を待てない。排他ロック中はこのタブで
      // 最後に確定した内容を予備にし、同一タスク内で全書き込みを発行する。
      if (leaving && writer.exclusive) {
        if (latest) store.put(latest, 'backup');
        store.put(next, 'primary');
        store.transaction.commit?.();
        return;
      }
      await writer.check(store);
      const { primary, backup } = await readSnapshots(store);
      const valid = readSnapshot(primary);
      const previous = valid ? primary : readSnapshot(backup) ? backup : null;
      if ((previous?.generation ?? 0) !== generation
          || (!previous && (primary !== undefined || backup !== undefined))) {
        setReadOnly(true);
        throw new Error('保存先の庭が変わりました。再読み込みしてください。');
      }
      if (valid) store.put(primary, 'backup');
      store.put(next, 'primary');
    });
    latest = next;
  }

  async function restore() {
    setReadOnly(!await writer.acquire());
    const loaded = await load();
    const { world, saved, source, error, migrated, newer } = loaded;
    if (newer) {
      setReadOnly(true);
      onNotice('新しい版の主保存があるため、予備を閲覧専用で開きました。');
    } else if (source === 'backup') onNotice('前回の予備保存から再開しました。');
    if (!world || readOnly) return { world: world ?? null, source, readOnly, error, absence: 0 };

    latest = saved;
    const now = Date.now();
    const absence = saved ? absenceLight(saved, now) : 0;
    pendingAbsence = absence;
    const next = copyForSave(world);
    const validation = validateWorld(next);
    if (!validation.ok) throw new Error(validation.error);
    try {
      await storeWorld(next, now, false);
    } catch (cause) {
      if (readOnly) throw cause;
      // 読み込めた世代を予備用に保持し、操作・手動書き出しには別の複製を渡す。
      return { world: structuredClone(world), source, readOnly, absence: 0,
        saveError: '保存できませんでした。庭の設定からバックアップを書き出せます。' };
    }
    applyCommittedAbsence(world);
    if (migrated) {
      const persisted = await load();
      if (persisted.source !== 'primary' || persisted.saved?.generation !== latest.generation) {
        throw new Error('新しい保存形式への移行を確認できません。');
      }
    }
    return { world, source, readOnly, absence, error: null };
  }

  async function open({ manage = false } = {}) {
    try {
      database = await openGardenDatabase();
      writer = createWriter(database, () => setReadOnly(true));
    } catch {
      onNotice(UNAVAILABLE);
      return { world: null, readOnly, temporary: true, error: manage ? UNAVAILABLE : null, absence: 0 };
    }
    try {
      if (manage) {
        setReadOnly(!await writer.acquire());
        return { world: null, readOnly, error: readOnly ? READ_ONLY : null, absence: 0 };
      }
      return await restore();
    } catch (error) {
      return { world: null, readOnly, error: `庭を再開できませんでした。${error.message}`, absence: 0 };
    }
  }

  async function save(world, { away: leaving = false } = {}) {
    if (!database) return { ok: false, error: UNAVAILABLE };
    if (readOnly || retired) return { ok: false, error: READ_ONLY };
    const validation = validateWorld(world);
    if (!validation.ok) return validation;
    const copy = copyForSave(world);
    const now = Date.now();
    return queue(async () => {
      if (away || retired) return { ok: leaving, error: leaving ? null : READ_ONLY };
      try {
        await storeWorld(copy, now, leaving);
        applyCommittedAbsence(world);
        if (leaving) {
          away = true;
          await writer.relinquish();
        }
        return { ok: true };
      } catch {
        return { ok: false, error: readOnly ? READ_ONLY : FAILED };
      }
    });
  }

  function resume(world) {
    return queue(async () => {
      if (!database || retired || (!away && !readOnly)) return { world, readOnly, absence: 0 };
      try {
        const restored = await restore();
        away = false;
        return restored;
      } catch (error) {
        setReadOnly(true);
        return { world, readOnly, error: `庭を再開できませんでした。${error.message}`, absence: 0 };
      }
    });
  }

  async function savePhoto(id, blob) {
    if (!database || photosFull || away || retired || readOnly) return { ok: false, error: UNAVAILABLE };
    try {
      await transact(database, ['worlds', 'photos'], 'readwrite', async (store, photos) => {
        await writer.check(store);
        photos.put(blob, id);
      });
      return { ok: true };
    } catch (error) {
      photosFull = error.name === 'QuotaExceededError';
      const message = photosFull ? '写真の容量が足りないため、自動撮影を停止しました。' : '写真を保存できませんでした。';
      onNotice(message);
      return { ok: false, error: message };
    }
  }

  async function loadPhoto(id) {
    if (!database) return null;
    try {
      return await transact(database, ['photos'], 'readonly', photos => requested(photos.get(id))) ?? null;
    } catch {
      onNotice('写真を読み込めませんでした。');
      return null;
    }
  }

  async function exportBackup(world) {
    const live = world && structuredClone(world);
    if (!database && live) return encodeBackup({ world: live }, []);
    const { versions, images } = await transact(database, ['worlds', 'photos'], 'readonly', async (store, photos) => {
      const [versions, ids, blobs] = await Promise.all([
        readSnapshots(store), requested(photos.getAllKeys()), requested(photos.getAll()),
      ]);
      return { versions, images: ids.map((id, index) => [id, blobs[index]]) };
    });
    const current = live ?? chooseSnapshot(versions).world;
    if (current) return encodeBackup({ world: current }, images);
    if (versions.primary === undefined && versions.backup === undefined) {
      versions.primary = window.localStorage.getItem(SAVE_KEY);
      versions.backup = window.localStorage.getItem(BACKUP_KEY);
    }
    return encodeBackup({ recovery: versions }, images);
  }

  // 取込・削除後に pagehide で旧世界が書き戻されるのを防ぐ。
  function replace(backup) {
    return queue(async () => {
      if (readOnly || away || retired) return { ok: false, error: READ_ONLY };
      if (!database) return { ok: false, error: UNAVAILABLE };
      try {
        await transact(database, ['worlds', 'photos'], 'readwrite', async (store, photos) => {
          await writer.check(store);
          if (!backup) {
            const result = resetWorld(window.localStorage);
            if (!result.ok) throw new Error(result.error);
          }
          store.delete('primary');
          store.delete('backup');
          photos.clear();
          if (backup) {
            const now = Date.now();
            store.put(snapshot(backup.world, (latest?.generation ?? 0) + 1, now, now, false), 'primary');
            for (const [id, image] of backup.photos) photos.put(image, id);
          }
        });
        retired = true;
        await writer.relinquish();
        return { ok: true };
      } catch {
        return { ok: false, error: backup ? 'バックアップを復元できませんでした。' : 'リセットできませんでした。保存の許可を確認してください。' };
      }
    });
  }

  async function importBackup(file) {
    try {
      return await replace(await decodeBackup(file));
    } catch {
      return { ok: false, error: 'バックアップを読み込めませんでした。ファイルを確認してください。' };
    }
  }

  async function close() {
    retired = true;
    await writer?.relinquish();
    database?.close();
  }

  return { open, close, save, resume, savePhoto, loadPhoto, exportBackup, importBackup,
    reset: () => replace(null), get readOnly() { return readOnly; } };
}
