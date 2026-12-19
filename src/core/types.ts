/**
 * types.ts — shared shapes used by the game logic in src/core/.
 * Nothing in this folder imports Babylon.js or touches the page, so all of it
 * can be unit-tested.
 */

/** The three possible results of a scenario decision (CLAUDE.md Section 6). */
export type Outcome = "safe" | "partly" | "unsafe";

/** One clue that an attack is fake. */
export interface RedFlag {
  id: string;
  text: string;
}

/** The parts of a scenario the core logic needs. The full entry is in scenarios.json. */
export interface ScenarioInfo {
  id: string;
  /** Display name, e.g. "Phishing". */
  title: string;
  /** The day the scenario is played on (1 or 2). Missing means Day 1. */
  day?: number;
  /** Position within its day (1, 2, 3). Scenarios are always played in this order. */
  order: number;
  /** The exit-code digit this scenario releases. */
  digit: number;
  /** Name of the badge for a safe result on the first try. */
  badge: string;
  /** Logical ID (assets.json) of the 3D object that starts the scenario. */
  locationObjectId: string;
  /** Text for the objective card. */
  objectiveText: string;
  redFlags: RedFlag[];
  debrief: {
    /** The one-line lesson shown at the end of the debrief. */
    lesson: string;
    /** Optional extra fact shown on a card. */
    card?: string;
  };
}

/** What happened when an outcome was applied. Used by the HUD, debrief and analytics. */
export interface OutcomeResult {
  scenarioId: string;
  outcome: Outcome;
  /** 1 for the first decision in this scenario, 2 after one unsafe choice, and so on. */
  attempt: number;
  xpAwarded: number;
  /** The digit released, or null (unsafe releases nothing). */
  digitAwarded: number | null;
  /** The badge earned, or null. */
  badgeAwarded: string | null;
  /** True if this was an unsafe choice. */
  breach: boolean;
  /** Breach Meter after this outcome. */
  breachCount: number;
  /** Seconds taken off the timer. */
  timePenalty: number;
  /** True if this breach filled the Breach Meter. */
  gameOver: boolean;
}

/** What happened when a hint was used. */
export interface HintResult {
  scenarioId: string;
  /** The red flag that was highlighted. */
  flagId: string;
  hintsLeft: number;
  timePenalty: number;
}

export type Ending = "clean" | "escaped" | "failed" | "quit";

/** One day of the game (scenarios.json "days"). */
export interface DayInfo {
  /** 1 or 2. */
  day: number;
  /** Short name shown on the HUD and the "day complete" screen, e.g. "Lunch break". */
  title: string;
  /** Where the day is played, e.g. "Pantry". */
  place?: string;
  /** Logical ID of the object where the day's exit code is typed (Day 1: the exit keypad). */
  exitObjectId: string;
}

/** How one day ended. Recorded when the day's lockdown is won, lost or abandoned. */
export interface DayResult {
  day: number;
  ending: Ending;
  failReason?: "breaches" | "timeout";
  timeLeft: number;
  timeUsed: number;
  /** XP earned on this day only. */
  xp: number;
  /** Breaches on this day only. */
  breaches: number;
  breachedScenarios: string[];
}

/** Everything the ENDING screen and the `game_end` analytics event need. */
export interface EndingResult {
  ending: Ending;
  /** Why the lockdown failed, when it did. */
  failReason?: "breaches" | "timeout";
  /** Time left on the last day played. */
  timeLeft: number;
  /** Time used, added up over all days. */
  timeUsed: number;
  /** XP over all days. */
  xp: number;
  /** Breaches over all days. */
  breaches: number;
  /** Scenario badge names plus bonus badge IDs. */
  badges: string[];
  /** IDs of scenarios where at least one unsafe choice was made (all days). */
  breachedScenarios: string[];
  /** How many scenarios were started, over all days (0 to 6). */
  scenariosReached: number;
  /** IDs of the scenarios that were started, in play order. */
  reachedScenarios: string[];
  /** One entry per day that was played. */
  days: DayResult[];
}
