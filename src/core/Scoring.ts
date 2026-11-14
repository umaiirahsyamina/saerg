/**
 * Scoring.ts — XP, exit-code digits, badges, the Breach Meter and hints.
 *
 * Pure logic (CLAUDE.md Section 6, "Outcomes"):
 *
 *   First decision in a scenario
 *     safe    → digit + 100 XP + scenario badge
 *     partly  → digit +  50 XP
 *     unsafe  → Breach Meter +1, −60 s, and the scenario must be retried
 *   After an unsafe choice in the same scenario
 *     safe    → digit + 50 XP, no badge
 *     partly  → digit + 25 XP
 *     unsafe  → another breach and another −60 s
 *
 * The time penalties are only REPORTED here (as `timePenalty`); the Game class
 * passes them on to the Timer. That keeps this file free of timing concerns.
 */
import { BONUS_BADGES, type Rules } from "./rules";
import type { Ending, HintResult, Outcome, OutcomeResult, ScenarioInfo } from "./types";

/** What has happened so far in one scenario. */
interface ScenarioRecord {
  /** Number of decisions made (safe, partly or unsafe). */
  attempts: number;
  /** Number of unsafe decisions. */
  unsafeCount: number;
  /** The first decision made, which decides the "Reporter" badge. */
  firstOutcome: Outcome | null;
  /** True once the digit has been released (safe or partly). */
  complete: boolean;
  badgeEarned: boolean;
  /** Red flags the player found by inspecting. */
  flagsFound: Set<string>;
  /** Red flags shown by a hint. */
  flagsHinted: Set<string>;
}

export class Scoring {
  private readonly records = new Map<string, ScenarioRecord>();
  private xpTotal = 0;
  private breachCount = 0;
  private hintsRemaining: number;

  constructor(
    private readonly scenarios: ScenarioInfo[],
    private readonly rules: Rules,
  ) {
    this.hintsRemaining = rules.hints;
    for (const scenario of scenarios) {
      this.records.set(scenario.id, {
        attempts: 0,
        unsafeCount: 0,
        firstOutcome: null,
        complete: false,
        badgeEarned: false,
        flagsFound: new Set(),
        flagsHinted: new Set(),
      });
    }
  }

  // ------------------------------------------------------------------ reading

  get xp(): number {
    return this.xpTotal;
  }

  get breaches(): number {
    return this.breachCount;
  }

  get hintsLeft(): number {
    return this.hintsRemaining;
  }

  /** True once the Breach Meter is full: the game is lost. */
  get isBreachedOut(): boolean {
    return this.breachCount >= this.rules.maxBreaches;
  }

  /** The exit code so far, in scenario order: a digit where earned, null where not. */
  get digits(): (number | null)[] {
    return this.scenarios.map((scenario) =>
      this.record(scenario.id).complete ? scenario.digit : null,
    );
  }

  get allDigitsEarned(): boolean {
    return this.digits.every((digit) => digit !== null);
  }

  /** The full exit code as text, e.g. "471936". */
  get exitCode(): string {
    return this.scenarios.map((scenario) => scenario.digit).join("");
  }

  /** Names of the scenario badges earned so far. */
  get scenarioBadges(): string[] {
    return this.scenarios
      .filter((scenario) => this.record(scenario.id).badgeEarned)
      .map((scenario) => scenario.badge);
  }

  /** IDs of scenarios with at least one unsafe choice. */
  get breachedScenarios(): string[] {
    return this.scenarios
      .filter((scenario) => this.record(scenario.id).unsafeCount > 0)
      .map((scenario) => scenario.id);
  }

  isComplete(scenarioId: string): boolean {
    return this.record(scenarioId).complete;
  }

  /** How many decisions have been made in a scenario so far. */
  attempts(scenarioId: string): number {
    return this.record(scenarioId).attempts;
  }

  /** "Reporter" badge: the FIRST decision was safe in every scenario. */
  get isPerfectReporter(): boolean {
    return this.scenarios.every((scenario) => this.record(scenario.id).firstOutcome === "safe");
  }

  // ----------------------------------------------------------------- outcomes

  /** Applies the result of a decision and reports what was awarded. */
  applyOutcome(scenarioId: string, outcome: Outcome): OutcomeResult {
    const scenario = this.scenario(scenarioId);
    const record = this.record(scenarioId);
    if (record.complete) {
      throw new Error(`Scenario "${scenarioId}" is already complete`);
    }

    record.attempts += 1;
    record.firstOutcome ??= outcome;
    const isRetry = record.unsafeCount > 0;

    const result: OutcomeResult = {
      scenarioId,
      outcome,
      attempt: record.attempts,
      xpAwarded: 0,
      digitAwarded: null,
      badgeAwarded: null,
      breach: false,
      breachCount: this.breachCount,
      timePenalty: 0,
      gameOver: false,
    };

    if (outcome === "unsafe") {
      record.unsafeCount += 1;
      this.breachCount += 1;
      result.breach = true;
      result.breachCount = this.breachCount;
      result.timePenalty = this.rules.breachPenaltySeconds;
      result.gameOver = this.isBreachedOut;
      return result;
    }

    // Safe or partly safe: the digit is released.
    record.complete = true;
    result.digitAwarded = scenario.digit;

    const xp = this.rules.xp;
    if (outcome === "safe") {
      result.xpAwarded = isRetry ? xp.retrySafe : xp.safe;
      if (!isRetry) {
        record.badgeEarned = true;
        result.badgeAwarded = scenario.badge;
      }
    } else {
      result.xpAwarded = isRetry ? xp.retryPartly : xp.partly;
    }
    this.xpTotal += result.xpAwarded;
    return result;
  }

  // -------------------------------------------------------- red flags + hints

  /**
   * Records that the player found a red flag by inspecting.
   * @returns true if it was new, false if it had already been found.
   */
  revealFlag(scenarioId: string, flagId: string): boolean {
    const record = this.record(scenarioId);
    const known = this.scenario(scenarioId).redFlags.some((flag) => flag.id === flagId);
    if (!known || record.flagsFound.has(flagId)) {
      return false;
    }
    record.flagsFound.add(flagId);
    return true;
  }

  /** IDs of red flags the player found by inspecting (not by hint). */
  flagsFound(scenarioId: string): string[] {
    return [...this.record(scenarioId).flagsFound];
  }

  /** The red flag the next hint would show: the first one neither found nor hinted yet. */
  nextHintFlag(scenarioId: string): string | null {
    const record = this.record(scenarioId);
    const next = this.scenario(scenarioId).redFlags.find(
      (flag) => !record.flagsFound.has(flag.id) && !record.flagsHinted.has(flag.id),
    );
    return next?.id ?? null;
  }

  /**
   * Uses a hint in a scenario.
   * @returns what was highlighted, or null if no hint could be used (none left,
   *          or every red flag is already known). A refused hint costs nothing.
   */
  useHint(scenarioId: string): HintResult | null {
    const flagId = this.nextHintFlag(scenarioId);
    if (this.hintsRemaining <= 0 || flagId === null) {
      return null;
    }
    this.hintsRemaining -= 1;
    this.record(scenarioId).flagsHinted.add(flagId);
    return {
      scenarioId,
      flagId,
      hintsLeft: this.hintsRemaining,
      timePenalty: this.rules.hintCostSeconds,
    };
  }

  // -------------------------------------------------------------------- debug

  /** Debug panel only: fill one Breach Meter slot without a scenario. */
  debugAddBreach(): void {
    this.breachCount = Math.min(this.rules.maxBreaches, this.breachCount + 1);
  }

  /** Debug panel only: release a scenario's digit with no XP and no badge. */
  debugGrantDigit(scenarioId: string): void {
    this.record(scenarioId).complete = true;
  }

  // ------------------------------------------------------------------ helpers

  private scenario(scenarioId: string): ScenarioInfo {
    const scenario = this.scenarios.find((entry) => entry.id === scenarioId);
    if (!scenario) {
      throw new Error(`Unknown scenario "${scenarioId}"`);
    }
    return scenario;
  }

  private record(scenarioId: string): ScenarioRecord {
    const record = this.records.get(scenarioId);
    if (!record) {
      throw new Error(`Unknown scenario "${scenarioId}"`);
    }
    return record;
  }
}

/**
 * Decides the ending (CLAUDE.md Section 6, "Endings").
 *
 *   Lockdown Failed : the Breach Meter is full, or the timer reached 00:00
 *   Clean Escape    : all digits and 0 breaches
 *   Escaped         : all digits and 1–2 breaches
 *
 * Returns null while the game is still undecided.
 */
export function determineEnding(state: {
  allDigitsEarned: boolean;
  breaches: number;
  timeLeft: number;
  maxBreaches: number;
}): Exclude<Ending, "quit"> | null {
  if (state.breaches >= state.maxBreaches || state.timeLeft <= 0) {
    return "failed";
  }
  if (!state.allDigitsEarned) {
    return null;
  }
  return state.breaches === 0 ? "clean" : "escaped";
}

/**
 * Decides which bonus badges are earned. They are only given for a successful
 * escape, never for a failed or abandoned game.
 */
export function bonusBadges(
  state: { ending: Ending; breaches: number; timeLeft: number; perfectReporter: boolean },
  rules: Rules,
): string[] {
  if (state.ending !== "clean" && state.ending !== "escaped") {
    return [];
  }
  const badges: string[] = [];
  if (state.breaches === 0) {
    badges.push(BONUS_BADGES.cleanEscape);
  }
  if (state.timeLeft > rules.speedBadgeSeconds) {
    badges.push(BONUS_BADGES.speedEscaper);
  }
  if (state.perfectReporter) {
    badges.push(BONUS_BADGES.reporter);
  }
  return badges;
}
