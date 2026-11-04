// 描画回数から独立した固定刻み。休止や大きな遅延は追いつき計算しない。
export class FixedClock {
  constructor(tickMs = 250) {
    this.tickMs = tickMs;
    this.reset();
  }

  reset() {
    this.previous = null;
    this.accumulated = 0;
  }

  advance(now, speed = 1) {
    if (this.previous === null) {
      this.previous = now;
      return 0;
    }
    const elapsed = now - this.previous;
    this.previous = now;
    if (elapsed < 0 || elapsed > 2000) {
      this.accumulated = 0;
      return 0;
    }
    this.accumulated += elapsed * speed;
    const count = Math.floor((this.accumulated + 1e-7) / this.tickMs);
    this.accumulated = Math.max(0, this.accumulated - count * this.tickMs);
    return count;
  }
}
