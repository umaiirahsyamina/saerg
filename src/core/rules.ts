/**
 * rules.ts — every number from the game rules (CLAUDE.md Section 6) in one place.
 *
 * Keeping the numbers here, instead of scattered through the code, means the
 * rules can be read (and checked against the specification) at a glance, and
 * the unit tests can use small custom values.
 */
export interface Rules {
  /** Lockdown countdown, in seconds (20:00). */
  timerSeconds: number;
  /** The timer turns red and the PA warns at this many seconds left (3:00). */
  warningSeconds: number;
  /** Number of Breach Meter slots. Filling the last one ends the game. */
  maxBreaches: number;
  /** Seconds lost for an unsafe choice. */
  breachPenaltySeconds: number;
  /** Hints available per game. */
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
  /** "Speed Escaper" needs MORE than this many seconds left at the exit (8:00). */
  speedBadgeSeconds: number;
}

export const RULES: Rules = {
  timerSeconds: 20 * 60,
  warningSeconds: 3 * 60,
  maxBreaches: 3,
  breachPenaltySeconds: 60,
  hints: 3,
  hintCostSeconds: 30,
  xp: { safe: 100, partly: 50, retrySafe: 50, retryPartly: 25 },
  speedBadgeSeconds: 8 * 60,
};

/** IDs of the three bonus badges. Their display names are in src/data/text.json. */
export const BONUS_BADGES = {
  cleanEscape: "cleanEscape",
  speedEscaper: "speedEscaper",
  reporter: "reporter",
} as const;
