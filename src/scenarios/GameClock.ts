/**
 * GameClock.ts — "wait 10 seconds" in GAME time.
 *
 * Scenario timing (a phone ringing again after 10 s, an 8 s idle nudge, the
 * pause between chat messages) must stop while the game is paused. A normal
 * browser timer would keep running. So instead the game tells this clock how
 * much time has passed each frame (`update`), and simply does not call it
 * while paused.
 *
 * `animate` does the same for movement: it calls a function every frame with
 * the progress so far (0 at the start, 1 at the end). The animated consequence
 * scenes (Milestone 10) move everything through it, so the pause menu freezes
 * them as well.
 *
 * `scale` speeds everything up for testing (?debug=1&fast=1).
 *
 * Pure logic, unit-tested.
 */
interface Waiter {
  remainingMs: number;
  resolve: () => void;
}

/** Called with the progress of an animation: 0 at the start, 1 at the end. */
export type FrameFn = (progress: number) => void;

interface Animation {
  elapsedMs: number;
  totalMs: number;
  onFrame: FrameFn;
  resolve: () => void;
}

export class GameClock {
  /** 1 = real time. 0.05 = twenty times faster. */
  scale = 1;
  private waiters: Waiter[] = [];
  private animations: Animation[] = [];

  /** A promise that resolves after this many milliseconds of game time. */
  wait = (milliseconds: number): Promise<void> => {
    return new Promise((resolve) => {
      this.waiters.push({ remainingMs: Math.max(0, milliseconds) * this.scale, resolve });
    });
  };

  /**
   * Runs `onFrame` every frame for this many milliseconds of game time, with the
   * progress from 0 to 1. Resolves after the last frame (progress exactly 1).
   */
  animate = (milliseconds: number, onFrame: FrameFn): Promise<void> => {
    return new Promise((resolve) => {
      const totalMs = Math.max(0, milliseconds) * this.scale;
      onFrame(0);
      if (totalMs === 0) {
        onFrame(1);
        resolve();
        return;
      }
      this.animations.push({ elapsedMs: 0, totalMs, onFrame, resolve });
    });
  };

  /** Advance the clock. Call once per frame, except while paused. */
  update(elapsedMs: number): void {
    if (elapsedMs <= 0) {
      return;
    }
    this.updateAnimations(elapsedMs);
    if (this.waiters.length === 0) {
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

  /** Moves every running animation on, and finishes the ones that have reached the end. */
  private updateAnimations(elapsedMs: number): void {
    if (this.animations.length === 0) {
      return;
    }
    const finished: Animation[] = [];
    this.animations = this.animations.filter((animation) => {
      animation.elapsedMs += elapsedMs;
      const progress = Math.min(1, animation.elapsedMs / animation.totalMs);
      try {
        animation.onFrame(progress);
      } catch (error) {
        // A broken drawing must not stop the other animations or the scenario timing.
        console.warn("[GameClock] An animation frame failed", error);
      }
      if (progress >= 1) {
        finished.push(animation);
        return false;
      }
      return true;
    });
    finished.forEach((animation) => animation.resolve());
  }

  /** How many waits and animations are still running (for tests). */
  get pending(): number {
    return this.waiters.length + this.animations.length;
  }
}
