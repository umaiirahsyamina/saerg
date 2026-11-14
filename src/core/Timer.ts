/**
 * Timer.ts — the lockdown countdown (CLAUDE.md Section 6, "Global rules").
 *
 * Pure logic: it does not read the clock itself. The game calls `tick(seconds)`
 * once per frame with the time that has passed, which also makes it easy to test
 * ("tick 17 minutes, expect the warning").
 *
 * Rules implemented here:
 *  - Counts down from 20:00 once started.
 *  - Can be paused for several reasons at once (pause menu, consequence, debrief).
 *    It only runs again when EVERY reason has been cleared.
 *  - Penalties (breach −60 s, hint −30 s) apply even while paused.
 *  - Warns once when 3:00 is reached and reports once when it hits 00:00.
 */
export interface TimerCallbacks {
  /** Called once when the time left first reaches the warning mark (3:00). */
  onWarning?: (timeLeft: number) => void;
  /** Called once when the time left reaches zero. */
  onExpire?: () => void;
}

export class Timer {
  private remaining: number;
  private started = false;
  private readonly pauseReasons = new Set<string>();
  private warned = false;
  private expired = false;

  constructor(
    private readonly totalSeconds: number,
    private readonly warningSeconds: number,
    private readonly callbacks: TimerCallbacks = {},
  ) {
    this.remaining = totalSeconds;
  }

  /** Seconds left, never below zero. */
  get timeLeft(): number {
    return this.remaining;
  }

  /** Seconds used so far. */
  get timeUsed(): number {
    return this.totalSeconds - this.remaining;
  }

  get isStarted(): boolean {
    return this.started;
  }

  get isPaused(): boolean {
    return this.pauseReasons.size > 0;
  }

  get isExpired(): boolean {
    return this.expired;
  }

  /** True once the display shows less than the warning mark ("under 3:00"): the HUD turns red. */
  get isLow(): boolean {
    return wholeSeconds(this.remaining) < this.warningSeconds;
  }

  /** Start counting down (when the tutorial ends). */
  start(): void {
    this.started = true;
  }

  /** Stop counting for good (the game has ended). The time left is kept. */
  stop(): void {
    this.started = false;
  }

  /** Pause for a named reason, e.g. "menu" or "sequence". */
  pause(reason: string): void {
    this.pauseReasons.add(reason);
  }

  /** Clear one pause reason. The timer runs again when no reasons are left. */
  resume(reason: string): void {
    this.pauseReasons.delete(reason);
  }

  /** Advance the countdown by the time that has passed since the last frame. */
  tick(seconds: number): void {
    if (!this.started || this.isPaused || seconds <= 0) {
      return;
    }
    this.subtract(seconds);
  }

  /** Take time off as a penalty. Unlike `tick`, this also works while paused. */
  penalise(seconds: number): void {
    if (!this.started || seconds <= 0) {
      return;
    }
    this.subtract(seconds);
  }

  /** Set the time left directly. Only the debug panel uses this. */
  setTimeLeft(seconds: number): void {
    this.remaining = Math.min(this.totalSeconds, Math.max(0, seconds));
    // Allow the warning and expiry to fire again if time was put back.
    this.warned = this.remaining <= this.warningSeconds;
    this.expired = false;
    this.checkMarks();
  }

  private subtract(seconds: number): void {
    this.remaining = Math.max(0, this.remaining - seconds);
    this.checkMarks();
  }

  /** Fires the warning and expiry callbacks, each at most once. */
  private checkMarks(): void {
    if (!this.started) {
      return;
    }
    if (!this.warned && this.remaining <= this.warningSeconds && this.remaining > 0) {
      this.warned = true;
      this.callbacks.onWarning?.(this.remaining);
    }
    if (!this.expired && this.remaining <= 0) {
      this.warned = true;
      this.expired = true;
      this.started = false;
      this.callbacks.onExpire?.();
    }
  }
}

/** A countdown shows the current second until it has fully passed, so round up. */
function wholeSeconds(seconds: number): number {
  return Math.ceil(Math.max(0, seconds));
}

/** Formats seconds as "MM:SS" for the HUD, e.g. 179.2 → "03:00", 65 → "01:05". */
export function formatTime(seconds: number): string {
  const total = wholeSeconds(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}
