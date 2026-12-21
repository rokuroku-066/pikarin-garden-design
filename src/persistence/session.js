import { restoreWorld, unsupportedVersion, validateWorld } from './storage.js';
import { createWriter, openGardenDatabase, readSnapshots, requested, transact } from './database.js';
import { decodeBackup, encodeBackup } from './backup.js';

const UNAVAILABLE = 'ブラウザの保存領域を利用できません。';
const READ_ONLY = '別のタブで庭を開いているため、閲覧専用です。';
const FAILED = '保存できませんでした。ブラウザの保存容量や保存の許可を確認してください。';

const timestamp = value => Number.isSafeInteger(value) && value >= 0;

function snapshot(world, generation, now) {
  return { generation, savedAt: now, world };
}

function readSnapshot(saved) {
  if (!saved || !timestamp(saved.generation) || !saved.generation || !timestamp(saved.savedAt)) return null;
  return restoreWorld(saved.world).world;
}

function chooseSnapshot({ primary, backup }) {
  if (primary === undefined && backup === undefined) return { world: null, source: null, error: null };
  const world = readSnapshot(primary);
  if (world) return { saved: primary, world, source: 'primary' };
  const fallback = readSnapshot(backup);
  if (fallback) return { saved: backup, world: fallback, source: 'backup', unsupported: unsupportedVersion(primary?.world) };
  return { error: '主保存と予備から庭を復元できませんでした。データを書き出すか、バックアップから復元してください。' };
}

export function createGardenSession({ onNotice = () => {}, onReadOnly = () => {} } = {}) {
  let database;
  let writer;
  let readOnly = false;
  let latest;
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

  async function storeWorld(world, now, leaving) {
    const generation = latest?.generation ?? 0;
    const next = snapshot(world, generation + 1, now);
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
      if (unsupportedVersion(primary?.world) || (previous?.generation ?? 0) !== generation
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
    const { world, saved, source, error, unsupported } = loaded;
    if (unsupported) {
      setReadOnly(true);
      onNotice('主保存が対応外の版のため、予備を閲覧専用で開きました。');
    } else if (source === 'backup') onNotice('前回の予備保存から再開しました。');
    if (!world || readOnly) return { world: world ?? null, source, readOnly, error };

    latest = saved;
    const now = Date.now();
    const next = structuredClone(world);
    const validation = validateWorld(next);
    if (!validation.ok) throw new Error(validation.error);
    try {
      await storeWorld(next, now, false);
    } catch (cause) {
      if (readOnly) throw cause;
      // 読み込めた世代を予備用に保持し、操作・手動書き出しには別の複製を渡す。
      return { world: structuredClone(world), source, readOnly,
        saveError: '保存できませんでした。庭の設定からバックアップを書き出せます。' };
    }
    return { world, source, readOnly, error: null };
  }

  async function open({ manage = false } = {}) {
    try {
      database = await openGardenDatabase();
      writer = createWriter(database, () => setReadOnly(true));
    } catch {
      onNotice(UNAVAILABLE);
      return { world: null, readOnly, temporary: true, error: manage ? UNAVAILABLE : null };
    }
    try {
      if (manage) {
        setReadOnly(!await writer.acquire());
        return { world: null, readOnly, error: readOnly ? READ_ONLY : null };
      }
      return await restore();
    } catch (error) {
      return { world: null, readOnly, error: `庭を再開できませんでした。${error.message}` };
    }
  }

  async function save(world, { away: leaving = false } = {}) {
    if (!database) return { ok: false, error: UNAVAILABLE };
    if (readOnly || retired) return { ok: false, error: READ_ONLY };
    const validation = validateWorld(world);
    if (!validation.ok) return validation;
    const copy = structuredClone(world);
    const now = Date.now();
    return queue(async () => {
      if (away || retired) return { ok: leaving, error: leaving ? null : READ_ONLY };
      try {
        await storeWorld(copy, now, leaving);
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
      if (!database || retired || (!away && !readOnly)) return { world, readOnly };
      try {
        const restored = await restore();
        away = false;
        return restored;
      } catch (error) {
        setReadOnly(true);
        return { world, readOnly, error: `庭を再開できませんでした。${error.message}` };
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
          store.delete('primary');
          store.delete('backup');
          photos.clear();
          if (backup) {
            const now = Date.now();
            store.put(snapshot(backup.world, (latest?.generation ?? 0) + 1, now), 'primary');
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
