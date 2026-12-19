/**
 * rules.ts — every number from the game rules (CLAUDE.md Section 6) in one place.
 *
 * Keeping the numbers here, instead of scattered through the code, means the
 * rules can be read (and checked against the specification) at a glance, and
 * the unit tests can use small custom values.
 */
export interface Rules {
  /** Lockdown countdown for EACH day, in seconds (10:00). */
  timerSeconds: number;
  /** The timer turns red and the PA warns at this many seconds left (2:00). */
  warningSeconds: number;
  /** Breach Meter slots per day. Filling the last one ends that day's lockdown. */
  maxBreaches: number;
  /** Seconds lost for an unsafe choice. */
  breachPenaltySeconds: number;
  /** Hints available per day. */
  hints: number;
  /** Seconds each hint costs. */
  hintCostSeconds: number;
  /** XP for each kind of result. */
  xp: {
    safe: number;
    partly: number;
    /** Safe, but only after an unsafe choice in the same scenario. */
    retrySafe: number;
    /** Partly safe, after an unsafe choice in the same scenario. */
    retryPartly: number;
  };
  /** "Speed Escaper" needs MORE than this many seconds left at the exit on EVERY day (4:00). */
  speedBadgeSeconds: number;
}

/**
 * The game is played over two days of three scenarios each, so the timer, the
 * Breach Meter and the hints are per day (halved from the original single
 * 20-minute, six-scenario lockdown). XP and badges add up over both days.
 */
export const RULES: Rules = {
  timerSeconds: 10 * 60,
  warningSeconds: 2 * 60,
  maxBreaches: 2,
  breachPenaltySeconds: 60,
  hints: 2,
  hintCostSeconds: 30,
  xp: { safe: 100, partly: 50, retrySafe: 50, retryPartly: 25 },
  speedBadgeSeconds: 4 * 60,
};

/** IDs of the three bonus badges. Their display names are in src/data/text.json. */
export const BONUS_BADGES = {
  cleanEscape: "cleanEscape",
  speedEscaper: "speedEscaper",
  reporter: "reporter",
} as const;
