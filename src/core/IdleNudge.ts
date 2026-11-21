/**
 * IdleNudge.ts — the "are you stuck?" reminder (CLAUDE.md Section 6, "Idle"):
 * after 60 seconds without progress, the objective card pulses and the
 * current target object glows.
 *
 *  - Time only counts while the nudge is ACTIVE (the player is meant to be
 *    finding the next object) and the game is running, so time spent reading
 *    an email or in the pause menu never counts.
 *  - Any progress (a choice, a new objective, a red flag found) resets it and
 *    stops a nudge that is showing.
 *
 * Pure logic, unit-tested.
 */
export interface IdleNudgeCallbacks {
  /** Called once when the player has been idle for the threshold. */
  onNudge: () => void;
  /** Called when a nudge that was showing should stop. */
  onClear: () => void;
}

/** Section 6: "After 60 s without progress". */
export const IDLE_NUDGE_SECONDS = 60;

export class IdleNudge {
  private idleSeconds = 0;
  private active = false;
  private nudging = false;

  constructor(
    private readonly callbacks: IdleNudgeCallbacks,
    private readonly thresholdSeconds = IDLE_NUDGE_SECONDS,
  ) {}

  /** True while the nudge is showing. */
  get isNudging(): boolean {
    return this.nudging;
  }

  /** Seconds counted towards the next nudge. */
  get idleTime(): number {
    return this.idleSeconds;
  }

  /** Whether idle time should count right now. Switching off also resets. */
  setActive(active: boolean): void {
    if (this.active !== active) {
      this.active = active;
      this.reset();
    }
  }

  /** The player made progress: start counting again from zero. */
  progress(): void {
    this.reset();
  }

  /** Call every frame (while the game is not paused) with the seconds that have passed. */
  tick(seconds: number): void {
    if (!this.active || seconds <= 0) {
      return;
    }
    this.idleSeconds += seconds;
    if (!this.nudging && this.idleSeconds >= this.thresholdSeconds) {
      this.nudging = true;
      this.callbacks.onNudge();
    }
  }

  private reset(): void {
    this.idleSeconds = 0;
    if (this.nudging) {
      this.nudging = false;
      this.callbacks.onClear();
    }
  }
}
