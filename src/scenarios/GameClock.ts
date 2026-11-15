/**
 * GameClock.ts — "wait 10 seconds" in GAME time.
 *
 * Scenario timing (a phone ringing again after 10 s, an 8 s idle nudge, the
 * pause between chat messages) must stop while the game is paused. A normal
 * browser timer would keep running. So instead the game tells this clock how
 * much time has passed each frame (`update`), and simply does not call it
 * while paused.
 *
 * `scale` speeds everything up for testing (?debug=1&fast=1).
 *
 * Pure logic, unit-tested.
 */
interface Waiter {
  remainingMs: number;
  resolve: () => void;
}

export class GameClock {
  /** 1 = real time. 0.05 = twenty times faster. */
  scale = 1;
  private waiters: Waiter[] = [];

  /** A promise that resolves after this many milliseconds of game time. */
  wait = (milliseconds: number): Promise<void> => {
    return new Promise((resolve) => {
      this.waiters.push({ remainingMs: Math.max(0, milliseconds) * this.scale, resolve });
    });
  };

  /** Advance the clock. Call once per frame, except while paused. */
  update(elapsedMs: number): void {
    if (this.waiters.length === 0 || elapsedMs <= 0) {
      return;
    }
    const finished: Waiter[] = [];
    this.waiters = this.waiters.filter((waiter) => {
      waiter.remainingMs -= elapsedMs;
      if (waiter.remainingMs <= 0) {
        finished.push(waiter);
        return false;
      }
      return true;
    });
    finished.forEach((waiter) => waiter.resolve());
  }

  /** How many waits are still running (for tests). */
  get pending(): number {
    return this.waiters.length;
  }
}
