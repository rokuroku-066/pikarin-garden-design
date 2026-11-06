import { performance } from 'node:perf_hooks';

// 初期化失敗後だけのcleanup。元のAPI errorは引数に受けず、別のError/nullを返す。
export async function closeFailedContext(context, timeout = 5000) {
  const end = performance.now() + timeout, expired = Symbol('close-deadline');
  let timer;
  try {
    const closing = Promise.resolve().then(() => context.close()).then(
      () => null, error => error instanceof Error ? error : new Error(String(error)),
    ); // late rejectもここで消費し、closeは1回だけ開始する。
    const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(expired), Math.max(0, timeout)); });
    const result = await Promise.race([closing, deadline]);
    if (result === expired || performance.now() >= end) {
      const error = new Error(`初期化失敗後のcontext.closeが${timeout}ms以内に完了しませんでした。`);
      error.code = 'CONTEXT_CLOSE_TIMEOUT';
      return error;
    }
    return result;
  } finally { clearTimeout(timer); }
}
