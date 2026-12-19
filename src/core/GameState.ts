/**
 * GameState.ts — the explicit state machine from CLAUDE.md Section 8.
 *
 *   BOOT → CONSENT → TITLE → PRE_QUIZ → INTRO → TUTORIAL → LOCKDOWN (Day 1) → EXIT_SEQUENCE
 *        → DAY_BREAK → DAY_INTRO → LOCKDOWN (Day 2) → EXIT_SEQUENCE
 *        → ENDING → POST_QUIZ → FEEDBACK → THANKS
 *   LOCKDOWN (Breach Meter full or 00:00) → FAILED → DAY_BREAK (after Day 1) or ENDING (after Day 2)
 *   Replay: THANKS → INTRO, and later ENDING → THANKS (consent and quizzes are skipped)
 *   Quit from the pause menu: any 3D state → THANKS
 *
 * Inside LOCKDOWN each scenario moves through "phases":
 *
 *   EXPLORE → INTERACT → (CONSEQUENCE) → DEBRIEF → CLUE → next scenario's EXPLORE
 *                              unsafe: DEBRIEF → INTERACT again (retry)
 *              after the day's last scenario: DEBRIEF → EXIT_CODE (typing the day's code)
 *
 * A "state machine" simply means: the game is always in exactly one state, and
 * only the moves listed below are allowed. An illegal move throws an error, so
 * a bug cannot quietly put the game somewhere impossible.
 */
export const GAME_STATES = [
  "BOOT",
  "CONSENT",
  "TITLE",
  "PRE_QUIZ",
  "INTRO",
  "TUTORIAL",
  "LOCKDOWN",
  "EXIT_SEQUENCE",
  "FAILED",
  "DAY_BREAK",
  "DAY_INTRO",
  "ENDING",
  "POST_QUIZ",
  "FEEDBACK",
  "THANKS",
] as const;
export type GameStateName = (typeof GAME_STATES)[number];

export const LOCKDOWN_PHASES = [
  "EXPLORE",
  "INTERACT",
  "CONSEQUENCE",
  "DEBRIEF",
  "CLUE",
  "EXIT_CODE",
] as const;
export type LockdownPhase = (typeof LOCKDOWN_PHASES)[number];

/** For each state, the states it may move to. */
const STATE_MOVES: Record<GameStateName, GameStateName[]> = {
  BOOT: ["CONSENT"],
  CONSENT: ["TITLE"],
  TITLE: ["PRE_QUIZ"],
  PRE_QUIZ: ["INTRO"],
  INTRO: ["TUTORIAL", "THANKS"],
  TUTORIAL: ["LOCKDOWN", "THANKS"],
  LOCKDOWN: ["EXIT_SEQUENCE", "FAILED", "THANKS"],
  EXIT_SEQUENCE: ["ENDING", "DAY_BREAK", "THANKS"],
  FAILED: ["ENDING", "DAY_BREAK"],
  // Between the days: the "Day 1 complete" screen, then the short Day 2 opening scene.
  DAY_BREAK: ["DAY_INTRO", "THANKS"],
  DAY_INTRO: ["LOCKDOWN", "THANKS"],
  ENDING: ["POST_QUIZ", "THANKS"],
  POST_QUIZ: ["FEEDBACK"],
  FEEDBACK: ["THANKS"],
  THANKS: ["INTRO"],
};

/** For each lockdown phase, the phases it may move to. */
const PHASE_MOVES: Record<LockdownPhase, LockdownPhase[]> = {
  // Closing an overlay without deciding goes back to EXPLORE.
  EXPLORE: ["INTERACT"],
  INTERACT: ["EXPLORE", "CONSEQUENCE", "DEBRIEF"],
  CONSEQUENCE: ["DEBRIEF"],
  DEBRIEF: ["INTERACT", "CLUE", "EXIT_CODE"],
  CLUE: ["EXPLORE"],
  EXIT_CODE: [],
};

/** States in which the player walks around the 3D office (and can pause). */
export const PLAYABLE_STATES: readonly GameStateName[] = [
  "INTRO",
  "TUTORIAL",
  "DAY_INTRO",
  "LOCKDOWN",
  "EXIT_SEQUENCE",
];

export class GameStateMachine {
  private state: GameStateName = "BOOT";
  private currentPhase: LockdownPhase = "EXPLORE";
  private index = 0;

  constructor(private scenarioCount: number) {}

  /** Each day has its own number of scenarios. Set when a new day begins. */
  setScenarioCount(count: number): void {
    this.scenarioCount = count;
  }

  get current(): GameStateName {
    return this.state;
  }

  /** Index of the current scenario within the current day (0, 1, 2). Only meaningful in LOCKDOWN. */
  get scenarioIndex(): number {
    return this.index;
  }

  /** Phase of the current scenario. Only meaningful in LOCKDOWN. */
  get phase(): LockdownPhase {
    return this.currentPhase;
  }

  get isLastScenario(): boolean {
    return this.index === this.scenarioCount - 1;
  }

  canGo(to: GameStateName): boolean {
    return STATE_MOVES[this.state].includes(to);
  }

  /** Move to another state. Entering LOCKDOWN always starts at scenario 1, EXPLORE. */
  go(to: GameStateName): void {
    if (!this.canGo(to)) {
      throw new Error(`Illegal state change: ${this.state} → ${to}`);
    }
    this.enter(to);
  }

  canSetPhase(to: LockdownPhase): boolean {
    return this.state === "LOCKDOWN" && PHASE_MOVES[this.currentPhase].includes(to);
  }

  /** Move the current scenario to another phase. */
  setPhase(to: LockdownPhase): void {
    if (!this.canSetPhase(to)) {
      throw new Error(`Illegal phase change: ${this.state}/${this.currentPhase} → ${to}`);
    }
    this.currentPhase = to;
  }

  /** After a clue: start the next scenario at EXPLORE. */
  nextScenario(): void {
    if (this.state !== "LOCKDOWN" || this.currentPhase !== "CLUE" || this.isLastScenario) {
      throw new Error(`Cannot start the next scenario from ${this.state}/${this.currentPhase}`);
    }
    this.index += 1;
    this.currentPhase = "EXPLORE";
  }

  /**
   * Debug panel only: jump straight to a state (and scenario), ignoring the rules above.
   */
  debugForce(to: GameStateName, scenarioIndex = 0): void {
    this.enter(to);
    this.index = Math.min(this.scenarioCount - 1, Math.max(0, scenarioIndex));
  }

  private enter(to: GameStateName): void {
    this.state = to;
    if (to === "LOCKDOWN") {
      this.index = 0;
      this.currentPhase = "EXPLORE";
    }
  }
}
