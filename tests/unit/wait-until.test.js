import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { waitUntil } from '../support/wait-until.js';
import { closeFailedContext } from '../support/close-failed-context.js';

const nativeSet = globalThis.setTimeout, nativeClear = globalThis.clearTimeout;
const sleep = ms => new Promise(resolve => nativeSet(resolve, ms));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function trackedTimers(body) {
  const descriptors = new Map(['setTimeout', 'clearTimeout'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const active = new Set();
  try {
    globalThis.setTimeout = function(callback, ms, ...args) {
      let handle;
      handle = Reflect.apply(nativeSet, this, [function(...values) {
        active.delete(handle); return Reflect.apply(callback, this, values);
      }, ms, ...args]);
      active.add(handle); return handle;
    };
    globalThis.clearTimeout = function(handle) { active.delete(handle); return Reflect.apply(nativeClear, this, [handle]); };
    await body(active);
    assert.equal(active.size, 0, 'helper終了後にdeadline/poll timerを残さない');
  } finally {
    for (const timer of active) nativeClear(timer);
    for (const [key, descriptor] of descriptors) Object.defineProperty(globalThis, key, descriptor);
  }
}

test('未解決predicateを全体期限で区切り、追加pollを重ねない', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    let calls = 0;
    await assert.rejects(waitUntil(() => { calls++; return new Promise(() => {}); }, '元の失敗メッセージ', 25),
      { message: '元の失敗メッセージ' });
    assert.equal(calls, 1);
  });
});

test('期限後のtrue/false/rejectは成功や新しいpollへ昇格しない', { concurrency: false }, async () => {
  for (const settlement of ['true', 'false', 'reject']) {
    await trackedTimers(async () => {
      const gate = deferred(); let calls = 0;
      await assert.rejects(waitUntil(() => { calls++; return gate.promise; }, 'deadline', 25), { message: 'deadline' });
      if (settlement === 'reject') gate.reject(new Error('late reject consumed'));
      else gate.resolve(settlement === 'true');
      await sleep(5);
      assert.equal(calls, 1);
    });
  }
});

test('期限前のsync throwを同じerrorのまま返し、timerを解放する', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    const original = new Error('predicate sentinel');
    await assert.rejects(waitUntil(() => { throw original; }, 'not this message', 1000), error => error === original);
  });
});

test('falseの後に逐次pollで成功でき、predicateは同時に1つまで', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    let active = 0, maximum = 0, calls = 0;
    await waitUntil(async () => {
      active++; maximum = Math.max(maximum, active);
      await sleep(5); active--; calls++;
      return calls === 2;
    }, 'should not time out', 1000);
    assert.equal(calls, 2); assert.equal(maximum, 1); assert.equal(active, 0);
  });
});

test('期限0でpredicateを呼ばず、timer配送より先に期限後trueが返っても成功しない', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    let calls = 0;
    await assert.rejects(waitUntil(() => { calls++; return true; }, 'zero', 0), { message: 'zero' });
    assert.equal(calls, 0);
    await assert.rejects(waitUntil(() => {
      const until = performance.now() + 30;
      while (performance.now() < until) {} // timer callbackがまだ配送できない同期処理を制御する。
      return true;
    }, 'expired before accepting true', 10), { message: 'expired before accepting true' });
  });
});

test('false後の40ms poll待ち中にも全体期限が勝ち、poll timerを残さない', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    let calls = 0;
    await assert.rejects(waitUntil(() => { calls++; return false; }, 'poll deadline', 25), { message: 'poll deadline' });
    assert.equal(calls, 1);
  });
});

test('期限前のasync rejectも元のerrorを保持する', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    const original = new Error('async sentinel');
    await assert.rejects(waitUntil(async () => { throw original; }, 'not timeout', 1000), error => error === original);
  });
});

test('initcloseは成功ならnull、拒否/同期例外は同じErrorを返し、closeを1回だけ呼ぶ', { concurrency: false }, async () => {
  for (const outcome of ['success', 'reject', 'throw']) await trackedTimers(async () => {
    const cleanupFailure = new Error('close failed'); let calls = 0;
    const context = { close() { calls++; if (outcome === 'throw') throw cleanupFailure;
      return outcome === 'reject' ? Promise.reject(cleanupFailure) : Promise.resolve(); } };
    const cleanupError = await closeFailedContext(context);
    assert.equal(calls, 1); assert.strictEqual(cleanupError, outcome === 'success' ? null : cleanupFailure);
  });
});

test('initclose未完も1回だけ開始し、5s既定と同じ有限経路でtimeout Errorを返す', { concurrency: false }, async () => {
  await trackedTimers(async () => {
    let calls = 0;
    const error = await closeFailedContext({ close() { calls++; return new Promise(() => {}); } }, 25);
    assert.equal(error.code, 'CONTEXT_CLOSE_TIMEOUT'); assert.equal(calls, 1);
  });
});

test('initcloseの期限後reject/成功は消費され、返却済みtimeoutを成功へ変えない', { concurrency: false }, async () => {
  for (const late of ['reject', 'resolve']) await trackedTimers(async () => {
    const gate = deferred(); let calls = 0;
    const error = await closeFailedContext({ close() { calls++; return gate.promise; } }, 25);
    assert.equal(error.code, 'CONTEXT_CLOSE_TIMEOUT');
    if (late === 'reject') gate.reject(new Error('late close reject')); else gate.resolve();
    await sleep(5); assert.equal(calls, 1); assert.equal(error.code, 'CONTEXT_CLOSE_TIMEOUT');
  });
});
