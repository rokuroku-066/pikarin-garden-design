import { SAVE_VERSION } from '../core/config.js';

export const DATABASE_NAME = 'pikarin-garden.v' + SAVE_VERSION;

export function openGardenDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('worlds');
      request.result.createObjectStore('photos');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

export function requested(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 最後のリクエスト成功後でも容量不足などで取引全体が破棄され得る。
// work 内の await はこの取引が発行する IDBRequest に限る。
export async function transact(database, names, mode, work) {
  const transaction = database.transaction(names, mode);
  const finished = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('保存処理が中断されました。'));
  });
  try {
    const result = await work(...names.map(name => transaction.objectStore(name)));
    await finished;
    return result;
  } catch (error) {
    try { transaction.abort(); } catch { /* 既に失敗で終了した取引 */ }
    await finished.catch(() => {});
    throw error;
  }
}

export async function readSnapshots(store) {
  const [primary, backup] = await Promise.all([requested(store.get('primary')), requested(store.get('backup'))]);
  return { primary, backup };
}

// Web Locks がない環境では、保存するたびに更新する期限付きの占有記録を使う。
export function createWriter(database, onLost) {
  const locks = navigator.locks;
  const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
  let release;

  function renew(store) {
    store.put({ token, until: Date.now() + 30000 }, 'writer');
  }

  async function acquire() {
    if (release) return true;
    if (locks) {
      return new Promise((resolve, reject) => {
        locks.request(DATABASE_NAME, { ifAvailable: true }, lock => {
          if (!lock) return resolve(false);
          return new Promise(unlock => {
            release = unlock;
            resolve(true);
          });
        }).catch(reject);
      });
    }
    const acquired = await transact(database, ['worlds'], 'readwrite', async store => {
      const owner = await requested(store.get('writer'));
      if (owner?.until > Date.now() && owner.token !== token) return false;
      renew(store);
      return true;
    });
    if (acquired) {
      release = () => transact(database, ['worlds'], 'readwrite', async store => {
        if ((await requested(store.get('writer')))?.token === token) store.delete('writer');
      });
    }
    return acquired;
  }

  async function check(store) {
    if (!release || (!locks && (await requested(store.get('writer')))?.token !== token)) {
      onLost();
      throw new Error('別のタブで庭を開いているため、閲覧専用です。');
    }
    if (!locks) renew(store);
  }

  async function relinquish() {
    const unlock = release;
    release = null;
    await unlock?.();
  }

  return { acquire, check, relinquish, get exclusive() { return Boolean(locks && release); } };
}
