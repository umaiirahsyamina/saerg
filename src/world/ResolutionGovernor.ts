/**
 * ResolutionGovernor.ts — keeps the game smooth on slower laptops.
 *
 * The target is at least 30 frames per second at 1080p on integrated graphics
 * (CLAUDE.md Section 2). If the frame rate stays below 30, the 3D view is
 * drawn at a slightly lower resolution (and stretched to fit), which is far
 * cheaper for the graphics chip. If there is plenty of headroom again, the
 * resolution goes back up. Menus and text are HTML, so they always stay sharp.
 *
 * Babylon.js calls the resolution step the "hardware scaling level":
 * 1 = full resolution, 1.5 = two-thirds of the pixels in each direction.
 *
 * Pure logic, unit-tested.
 */
export interface GovernorSettings {
  /** Below this frame rate the resolution drops. */
  lowFps: number;
  /** Above this frame rate the resolution may rise again. */
  highFps: number;
  /** Seconds the frame rate must stay low (or high) before changing anything. */
  patienceSeconds: number;
  /** Change per step. */
  step: number;
  /** Lowest resolution allowed (largest scaling level). */
  maxLevel: number;
}

export const DEFAULT_GOVERNOR: GovernorSettings = {
  lowFps: 30,
  highFps: 55,
  patienceSeconds: 3,
  step: 0.25,
  maxLevel: 2,
};

export class ResolutionGovernor {
  private level = 1;
  private lowFor = 0;
  private highFor = 0;

  constructor(private readonly settings: GovernorSettings = DEFAULT_GOVERNOR) {}

  /** The current hardware scaling level (1 = full resolution). */
  get scalingLevel(): number {
    return this.level;
  }

  /**
   * Call regularly with the measured frame rate.
   * @returns the new scaling level if it changed, otherwise null.
   */
  update(fps: number, elapsedSeconds: number): number | null {
    const { lowFps, highFps, patienceSeconds, step, maxLevel } = this.settings;
    if (!Number.isFinite(fps) || fps <= 0 || elapsedSeconds <= 0) {
      return null;
    }
    this.lowFor = fps < lowFps ? this.lowFor + elapsedSeconds : 0;
    this.highFor = fps > highFps ? this.highFor + elapsedSeconds : 0;

    if (this.lowFor >= patienceSeconds && this.level < maxLevel) {
      this.level = Math.min(maxLevel, this.level + step);
      this.lowFor = 0;
      return this.level;
    }
    // Going back up waits twice as long, so the picture does not keep flickering
    // between two sizes.
    if (this.highFor >= patienceSeconds * 2 && this.level > 1) {
      this.level = Math.max(1, this.level - step);
      this.highFor = 0;
      return this.level;
    }
    return null;
  }
}
