import { performance } from 'node:perf_hooks';

// Node側の単調時計でpredicate待ちも含めて区切る。期限は元predicateを取消さない。
export async function waitUntil(predicate, message, timeout = 10000) {
  const end = performance.now() + timeout;
  const expired = Symbol('deadline');
  let deadlineTimer, pollTimer;
  const deadline = new Promise(resolve => {
    deadlineTimer = setTimeout(() => resolve(expired), Math.max(0, timeout));
  });
  const timeoutError = () => new Error(message);
  try {
    for (;;) {
      if (performance.now() >= end) throw timeoutError();
      // rejectも値にするので、期限後のlate rejectを未処理にしない。
      const pending = Promise.resolve().then(predicate).then(
        value => ({ value }), error => ({ error, rejected: true }),
      );
      const result = await Promise.race([pending, deadline]);
      if (result === expired || performance.now() >= end) throw timeoutError();
      if (result.rejected) throw result.error;
      if (result.value) return;
      // 前predicateがsettleしてから40ms待つ。未解決の間は次を呼ばない。
      const pause = new Promise(resolve => { pollTimer = setTimeout(resolve, 40); });
      const waited = await Promise.race([pause, deadline]);
      clearTimeout(pollTimer); pollTimer = undefined;
      if (waited === expired) throw timeoutError();
    }
  } finally {
    clearTimeout(deadlineTimer);
    clearTimeout(pollTimer);
  }
}
