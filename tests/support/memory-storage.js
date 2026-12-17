// localStorage と同じ文字列読み書きだけを使う、失敗注入可能な検証用保存先。
export function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    failRead: false,
    failWriteKey: null,
    getItem(key) {
      if (this.failRead) throw new Error('SecurityError');
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (this.failWriteKey === key || this.failWriteKey === '*') throw new Error('QuotaExceededError');
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); },
  };
}
