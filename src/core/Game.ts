/**
 * Game.ts — the conductor. It owns the state machine, the timer and the scoring,
 * and applies the rules that connect them, for example:
 *
 *   "an unsafe choice adds a breach (Scoring), costs 60 s (Timer), and the third
 *    breach ends the game (state machine)".
 *
 * The game is played over DAYS (Day 1: office, Day 2: pantry). Each day has its
 * own three scenarios, countdown, Breach Meter, hints and exit code; XP, badges
 * and the research record add up over the whole game.
 *
 * It contains no Babylon.js and no page code, so every rule can be unit-tested.
 * The rest of the program talks to it in two ways:
 *   - it CALLS methods when something happens (`resolveOutcome("safe")`, `useHint()`),
 *   - it LISTENS to `game.events` to react (update analytics, play a sound, ...).
 */
import { EventBus } from "./EventBus";
import {
  GameStateMachine,
  PLAYABLE_STATES,
  type GameStateName,
  type LockdownPhase,
} from "./GameState";
import { RULES, type Rules } from "./rules";
import { bonusBadges, determineEnding, Scoring } from "./Scoring";
import { Timer } from "./Timer";
import type {
  DayInfo,
  DayResult,
  Ending,
  EndingResult,
  HintResult,
  Outcome,
  OutcomeResult,
  ScenarioInfo,
} from "./types";

/** Events announced on `game.events`, with the data each one carries. */
export interface GameEvents {
  stateChanged: { from: GameStateName; to: GameStateName };
  phaseChanged: { scenarioIndex: number; phase: LockdownPhase };
  /** The timer reached 3:00. */
  timerWarning: { timeLeft: number };
  /** The current scenario's object was used for the first time. */
  scenarioStarted: { scenarioId: string; timeLeft: number };
  /** The player picked an option in a scenario. */
  choiceMade: {
    scenarioId: string;
    nodeId: string;
    optionId: string;
    outcome?: Outcome;
    secondsSinceScenarioStart: number;
    attempt: number;
  };
  /** The player reported the attack through a safe channel. */
  reported: { scenarioId: string; channel: string };
  outcome: OutcomeResult;
  hintUsed: HintResult;
  flagFound: { scenarioId: string; flagId: string };
  /** The player tried to use a later scenario's object. */
  wrongOrder: { objectId: string };
  /** One day's lockdown was won or lost (Day 1 always continues to Day 2). */
  dayEnded: DayResult;
  /** The game was won, lost or abandoned. */
  ended: EndingResult;
  replay: { replayNumber: number };
}

/** Everything the HUD shows, gathered in one object. */
export interface HudSnapshot {
  state: GameStateName;
  phase: LockdownPhase;
  /** 1, 2 or 3: position within the current day. */
  scenarioNumber: number;
  /** Scenarios on the current day. */
  scenarioCount: number;
  /** 1 or 2. */
  day: number;
  dayCount: number;
  dayTitle: string;
  objectiveText: string;
  timeLeft: number;
  /** Under 3:00: show the timer in red. */
  timerLow: boolean;
  /** True while the countdown is actually moving. */
  timerRunning: boolean;
  digits: (number | null)[];
  /** Breaches on the current day. */
  breaches: number;
  maxBreaches: number;
  /** XP over all days so far. */
  xp: number;
  hintsLeft: number;
  hintCost: number;
  /** False greys out the hint button. */
  canHint: boolean;
  scenarioBadges: { name: string; earned: boolean }[];
}

/** Timer pause reasons. */
const PAUSE_MENU = "menu";
const PAUSE_SEQUENCE = "sequence";

/** The day a scenario belongs to (scenarios without one are on Day 1). */
function dayOf(scenario: ScenarioInfo): number {
  return scenario.day ?? 1;
}

/**
 * Days found in the scenario list, used when no "days" table is given (the unit
 * tests, or a one-day version of the game). The code is typed where the last
 * scenario of the day is played.
 */
function defaultDays(scenarios: ScenarioInfo[]): DayInfo[] {
  const numbers = [...new Set(scenarios.map(dayOf))].sort((a, b) => a - b);
  return numbers.map((day) => {
    const own = scenarios.filter((scenario) => dayOf(scenario) === day);
    return { day, title: `Day ${day}`, exitObjectId: own[own.length - 1].locationObjectId };
  });
}

export class Game {
  readonly events = new EventBus<GameEvents>();
  /** Every scenario of the game, in play order (Day 1 first). */
  readonly scenarios: ScenarioInfo[];
  readonly days: DayInfo[];

  private readonly machine: GameStateMachine;
  /** One countdown and one score sheet per day; index 0 is Day 1. */
  private timers: Timer[] = [];
  private scorings: Scoring[] = [];
  private currentDay = 0;
  /** How each finished day ended. */
  private dayResults: DayResult[] = [];
  /** IDs of the scenarios started so far, in play order. */
  private reached: string[] = [];

  /** True after an unsafe choice, until the retry begins. */
  private retryPending = false;
  /** Seconds since the current scenario's object was first used (for analytics). */
  private scenarioSeconds = 0;
  private endingResult: EndingResult | null = null;
  private replays = 0;
  private menuPaused = false;

  constructor(
    scenarios: ScenarioInfo[],
    readonly rules: Rules = RULES,
    days?: DayInfo[],
  ) {
    this.scenarios = [...scenarios].sort((a, b) => dayOf(a) - dayOf(b) || a.order - b.order);
    this.days = days ?? defaultDays(this.scenarios);
    this.machine = new GameStateMachine(this.scenariosOfDay(0).length);
    this.newRun();
  }

  // ------------------------------------------------------------------ reading

  get state(): GameStateName {
    return this.machine.current;
  }

  get phase(): LockdownPhase {
    return this.machine.phase;
  }

  get scenarioIndex(): number {
    return this.machine.scenarioIndex;
  }

  get currentScenario(): ScenarioInfo {
    return this.dayScenarios[this.machine.scenarioIndex];
  }

  /** Index of the current day: 0 for Day 1, 1 for Day 2. */
  get dayIndex(): number {
    return this.currentDay;
  }

  get day(): DayInfo {
    return this.days[this.currentDay];
  }

  get isLastDay(): boolean {
    return this.currentDay === this.days.length - 1;
  }

  /** The current day's scenarios, in order. */
  get dayScenarios(): ScenarioInfo[] {
    return this.scenariosOfDay(this.currentDay);
  }

  /** The current day's countdown. */
  get timer(): Timer {
    return this.timers[this.currentDay];
  }

  /** The current day's score sheet (digits, Breach Meter, hints). */
  get scoring(): Scoring {
    return this.scorings[this.currentDay];
  }

  /** How each finished day ended, Day 1 first. */
  get dayHistory(): DayResult[] {
    return [...this.dayResults];
  }

  /** XP over all days so far. */
  get totalXp(): number {
    return this.scorings.reduce((sum, scoring) => sum + scoring.xp, 0);
  }

  /** Breaches over all days so far. */
  get totalBreaches(): number {
    return this.scorings.reduce((sum, scoring) => sum + scoring.breaches, 0);
  }

  /** Red flags found by inspecting in any scenario, whatever its day. */
  flagsFound(scenarioId: string): string[] {
    return this.scoringOf(scenarioId).flagsFound(scenarioId);
  }

  /** The final result, once the game has been won, lost or abandoned. */
  get result(): EndingResult | null {
    return this.endingResult;
  }

  /** 0 for the first playthrough, 1 for the first replay, and so on. */
  get replayNumber(): number {
    return this.replays;
  }

  get isReplay(): boolean {
    return this.replays > 0;
  }

  get isPaused(): boolean {
    return this.menuPaused;
  }

  /** True in the states where the player walks around the office. */
  get isPlayable(): boolean {
    return PLAYABLE_STATES.includes(this.state);
  }

  /** Hints work during a scenario, while the clock is running, if any are left. */
  get canHint(): boolean {
    return (
      this.state === "LOCKDOWN" &&
      (this.phase === "EXPLORE" || this.phase === "INTERACT") &&
      !this.menuPaused &&
      this.scoring.hintsLeft > 0 &&
      this.scoring.nextHintFlag(this.currentScenario.id) !== null
    );
  }

  snapshot(): HudSnapshot {
    const scoring = this.scoring;
    return {
      state: this.state,
      phase: this.phase,
      scenarioNumber: this.scenarioIndex + 1,
      scenarioCount: this.dayScenarios.length,
      day: this.day.day,
      dayCount: this.days.length,
      dayTitle: this.day.title,
      objectiveText: this.currentScenario.objectiveText,
      timeLeft: this.timer.timeLeft,
      timerLow: this.timer.isLow,
      timerRunning: this.timer.isStarted && !this.timer.isPaused,
      digits: scoring.digits,
      breaches: scoring.breaches,
      maxBreaches: this.rules.maxBreaches,
      xp: this.totalXp,
      hintsLeft: scoring.hintsLeft,
      hintCost: this.rules.hintCostSeconds,
      canHint: this.canHint,
      scenarioBadges: this.scenarios.map((scenario) => ({
        name: scenario.badge,
        earned: this.scoringOf(scenario.id).scenarioBadges.includes(scenario.badge),
      })),
    };
  }

  // ------------------------------------------------------------ state changes

  /** Move to another top-level state (must be a legal move). */
  goTo(to: GameStateName): void {
    const from = this.state;
    this.machine.go(to);
    this.afterStateChange(from, to);
  }

  /** TUTORIAL (Day 1) or DAY_INTRO (Day 2) → LOCKDOWN: the day's countdown starts. */
  startLockdown(): void {
    this.goTo("LOCKDOWN");
  }

  /** EXIT_SEQUENCE → DAY_BREAK (more days to play) or ENDING (the last day). */
  finishExitSequence(): void {
    this.goTo(this.isLastDay ? "ENDING" : "DAY_BREAK");
  }

  /**
   * FAILED → DAY_BREAK or ENDING. A failed Day 1 still continues to Day 2, so that
   * every participant meets all six attacks.
   */
  finishFailure(): void {
    this.goTo(this.isLastDay ? "ENDING" : "DAY_BREAK");
  }

  /** DAY_BREAK → DAY_INTRO: the next day begins with a fresh timer, Breach Meter and hints. */
  startNextDay(): void {
    if (this.state !== "DAY_BREAK" || this.isLastDay) {
      throw new Error("The next day can only start from the DAY_BREAK screen");
    }
    this.enterDay(this.currentDay + 1);
    this.goTo("DAY_INTRO");
  }

  /** ENDING → POST_QUIZ, or straight to THANKS on a replay (quizzes are skipped). */
  continueAfterEnding(): void {
    this.goTo(this.isReplay ? "THANKS" : "POST_QUIZ");
  }

  /** Pause menu (or the DAY_BREAK screen) → Quit: record the result and go to THANKS. */
  quit(): void {
    if (!this.isPlayable && this.state !== "DAY_BREAK") {
      return;
    }
    this.setPaused(false);
    if (this.state === "LOCKDOWN") {
      this.endDay("quit");
    }
    this.finish("quit");
    this.goTo("THANKS");
  }

  /** THANKS → "Play again": a fresh run that skips consent and both quizzes. */
  replay(): void {
    if (this.state !== "THANKS") {
      throw new Error("Replay is only possible from the THANKS screen");
    }
    this.replays += 1;
    this.newRun();
    this.events.emit("replay", { replayNumber: this.replays });
    this.goTo("INTRO");
  }

  // ---------------------------------------------------------- scenario phases

  /**
   * Checks an object the player pressed E on against the fixed scenario order.
   *  - "current": it starts (or continues) the current scenario
   *  - "later"  : it belongs to a later scenario → "Not now. Finish your current check first."
   *  - "none"   : it is not a scenario object right now
   */
  checkInteraction(objectId: string): "current" | "later" | "none" {
    if (this.state !== "LOCKDOWN") {
      return "none";
    }
    if (this.phase === "EXIT_CODE") {
      // All checks are done: only the place where the code is typed matters now.
      return objectId === this.day.exitObjectId ? "current" : "none";
    }
    if (this.currentScenario.locationObjectId === objectId) {
      return "current";
    }
    const isLater = this.dayScenarios
      .slice(this.scenarioIndex + 1)
      .some((scenario) => scenario.locationObjectId === objectId);
    if (isLater) {
      this.events.emit("wrongOrder", { objectId });
      return "later";
    }
    return "none";
  }

  /**
   * EXPLORE → INTERACT: the player used the current scenario's object.
   * @returns true if this is the first time (analytics `scenario_start`).
   */
  beginInteraction(): boolean {
    this.setPhase("INTERACT");
    const firstTime = !this.reached.includes(this.currentScenario.id);
    if (firstTime) {
      this.reached.push(this.currentScenario.id);
      this.scenarioSeconds = 0;
      this.events.emit("scenarioStarted", {
        scenarioId: this.currentScenario.id,
        timeLeft: this.timer.timeLeft,
      });
    }
    return firstTime;
  }

  /** INTERACT → EXPLORE: the player closed the overlay without deciding. */
  cancelInteraction(): void {
    this.setPhase("EXPLORE");
  }

  /** Notes which option the player picked (analytics `choice_made`). Changes nothing else. */
  recordChoice(nodeId: string, optionId: string, outcome?: Outcome): void {
    const scenarioId = this.currentScenario.id;
    this.events.emit("choiceMade", {
      scenarioId,
      nodeId,
      optionId,
      outcome,
      secondsSinceScenarioStart: Math.round(this.scenarioSeconds),
      attempt: this.scoring.attempts(scenarioId) + 1,
    });
  }

  /** Notes that the player reported the attack (analytics `reported`). */
  recordReport(channel: string): void {
    this.events.emit("reported", { scenarioId: this.currentScenario.id, channel });
  }

  /** The player made a decision. Applies score, breach and time rules. */
  resolveOutcome(outcome: Outcome): OutcomeResult {
    if (this.state !== "LOCKDOWN" || this.phase !== "INTERACT") {
      throw new Error(`Cannot resolve an outcome in ${this.state}/${this.phase}`);
    }
    const result = this.scoring.applyOutcome(this.currentScenario.id, outcome);
    this.events.emit("outcome", result);

    if (result.gameOver) {
      // A full Breach Meter ends the day's lockdown immediately.
      this.fail("breaches");
      return result;
    }

    this.retryPending = result.breach;
    this.setPhase(result.breach ? "CONSEQUENCE" : "DEBRIEF");
    // The penalty applies even though the timer is now paused for the sequence.
    // If it empties the clock, the timer calls fail("timeout") by itself.
    this.timer.penalise(result.timePenalty);
    return result;
  }

  /** CONSEQUENCE → DEBRIEF. */
  finishConsequence(): void {
    this.setPhase("DEBRIEF");
  }

  /**
   * After the debrief:
   *  - unsafe choice   → back to INTERACT to retry
   *  - day's last scenario → EXIT_CODE (type the day's code)
   *  - otherwise       → CLUE for the next scenario
   */
  finishDebrief(): void {
    if (this.retryPending) {
      this.retryPending = false;
      this.setPhase("INTERACT");
    } else if (this.machine.isLastScenario) {
      this.setPhase("EXIT_CODE");
    } else {
      this.setPhase("CLUE");
    }
  }

  /** CLUE → the next scenario's EXPLORE. */
  finishClue(): void {
    this.machine.nextScenario();
    this.updateSequencePause();
    this.events.emit("phaseChanged", { scenarioIndex: this.scenarioIndex, phase: this.phase });
  }

  /**
   * The player typed the day's code on the keypad.
   * @returns true if it was correct (the game moves to EXIT_SEQUENCE).
   */
  submitExitCode(code: string): boolean {
    if (this.state !== "LOCKDOWN" || this.phase !== "EXIT_CODE") {
      return false;
    }
    if (!this.scoring.allDigitsEarned || code !== this.scoring.exitCode) {
      return false;
    }
    const ending = determineEnding({
      allDigitsEarned: true,
      breaches: this.scoring.breaches,
      timeLeft: this.timer.timeLeft,
      maxBreaches: this.rules.maxBreaches,
    });
    this.endDay(ending ?? "escaped");
    if (this.isLastDay) {
      this.finish(this.overallEnding());
    }
    this.goTo("EXIT_SEQUENCE");
    return true;
  }

  // -------------------------------------------------------- hints, flags, time

  /** Uses a hint: −30 s and one red flag is highlighted. Returns null if refused. */
  useHint(): HintResult | null {
    if (!this.canHint) {
      return null;
    }
    const hint = this.scoring.useHint(this.currentScenario.id);
    if (hint) {
      this.events.emit("hintUsed", hint);
      this.timer.penalise(hint.timePenalty);
    }
    return hint;
  }

  /** The player found a red flag of the current scenario by inspecting. */
  revealFlag(flagId: string): boolean {
    if (this.state !== "LOCKDOWN") {
      return false;
    }
    const scenarioId = this.currentScenario.id;
    const isNew = this.scoring.revealFlag(scenarioId, flagId);
    if (isNew) {
      this.events.emit("flagFound", { scenarioId, flagId });
    }
    return isNew;
  }

  /** Pause menu opened or closed. */
  setPaused(paused: boolean): void {
    this.menuPaused = paused;
    if (paused) {
      this.timer.pause(PAUSE_MENU);
    } else {
      this.timer.resume(PAUSE_MENU);
    }
  }

  /** Call once per frame with the seconds that have passed. */
  tick(seconds: number): void {
    if (this.state === "LOCKDOWN") {
      this.timer.tick(seconds);
      if (!this.menuPaused) {
        this.scenarioSeconds += seconds;
      }
    }
  }

  // -------------------------------------------------------------------- debug
  // The methods below skip the normal rules. Only the debug panel (?debug=1) calls them.

  debugJumpToState(to: GameStateName): void {
    const from = this.state;
    if (to === "DAY_INTRO" && this.isLastDay === false && this.currentDay === 0) {
      // The Day 2 opening scene belongs to Day 2.
      this.debugMoveToDay(1);
    }
    this.machine.debugForce(to, to === "LOCKDOWN" ? 0 : this.scenarioIndex);
    if ((to === "ENDING" || to === "FAILED" || to === "DAY_BREAK") && !this.endingResult) {
      // Arriving here without playing: report the current standing.
      const ending = determineEnding({
        allDigitsEarned: this.scoring.allDigitsEarned,
        breaches: this.scoring.breaches,
        timeLeft: this.timer.timeLeft,
        maxBreaches: this.rules.maxBreaches,
      });
      if (!this.dayResults.some((result) => result.day === this.day.day)) {
        this.endDay(ending ?? "failed", ending ? undefined : "timeout");
      }
      if (to !== "DAY_BREAK") {
        this.endingResult = this.buildResult(this.overallEnding());
      }
    }
    this.afterStateChange(from, to);
  }

  /**
   * Jump into LOCKDOWN at a scenario, counted over the whole game (0–5).
   * Earlier digits of that day are granted with no XP or badge; earlier days count as escaped.
   */
  debugJumpToScenario(index: number): void {
    const from = this.state;
    const target = this.scenarios[Math.min(this.scenarios.length - 1, Math.max(0, index))];
    const dayIndex = this.days.findIndex((day) => day.day === dayOf(target));
    if (dayIndex !== this.currentDay) {
      this.debugMoveToDay(dayIndex);
    }
    this.machine.debugForce("LOCKDOWN", this.dayScenarios.indexOf(target));
    this.dayScenarios
      .slice(0, this.scenarioIndex)
      .filter((scenario) => !this.scoring.isComplete(scenario.id))
      .forEach((scenario) => this.scoring.debugGrantDigit(scenario.id));
    this.retryPending = false;
    this.endingResult = null;
    this.afterStateChange(from, "LOCKDOWN");
  }

  /** Debug only: make another day the current one. Days before it count as escaped. */
  private debugMoveToDay(dayIndex: number): void {
    this.dayResults = this.dayResults.filter((result) => result.day < this.days[dayIndex].day);
    for (let earlier = 0; earlier < dayIndex; earlier += 1) {
      if (!this.dayResults.some((result) => result.day === this.days[earlier].day)) {
        this.dayResults.push(this.summariseDay(earlier, "escaped"));
      }
    }
    this.enterDay(dayIndex);
  }

  debugAddBreach(): void {
    this.scoring.debugAddBreach();
    if (this.scoring.isBreachedOut) {
      this.fail("breaches");
    }
  }

  debugSetTimeLeft(seconds: number): void {
    this.timer.setTimeLeft(seconds);
  }

  /** Throw away all progress and return to the tutorial. */
  debugReset(): void {
    const from = this.state;
    this.newRun();
    this.machine.debugForce("TUTORIAL");
    this.afterStateChange(from, "TUTORIAL");
  }

  // ------------------------------------------------------------------ helpers

  /** Fresh timers and score sheets for a new playthrough, starting on Day 1. */
  private newRun(): void {
    this.timers = this.days.map(
      () =>
        new Timer(this.rules.timerSeconds, this.rules.warningSeconds, {
          onWarning: (timeLeft) => this.events.emit("timerWarning", { timeLeft }),
          onExpire: () => this.fail("timeout"),
        }),
    );
    this.scorings = this.days.map(
      (_, index) => new Scoring(this.scenariosOfDay(index), this.rules),
    );
    this.dayResults = [];
    this.reached = [];
    this.endingResult = null;
    this.enterDay(0);
  }

  /** Makes a day the current one (its timer and score sheet are used from now on). */
  private enterDay(dayIndex: number): void {
    this.currentDay = dayIndex;
    this.machine.setScenarioCount(this.scenariosOfDay(dayIndex).length);
    this.retryPending = false;
    if (this.menuPaused) {
      this.timer.pause(PAUSE_MENU);
    }
  }

  private scenariosOfDay(dayIndex: number): ScenarioInfo[] {
    const day = this.days[dayIndex].day;
    return this.scenarios.filter((scenario) => dayOf(scenario) === day);
  }

  /** The score sheet of the day a scenario belongs to. */
  private scoringOf(scenarioId: string): Scoring {
    const scenario = this.scenarios.find((entry) => entry.id === scenarioId);
    const index = scenario ? this.days.findIndex((day) => day.day === dayOf(scenario)) : -1;
    if (index < 0) {
      throw new Error(`Unknown scenario "${scenarioId}"`);
    }
    return this.scorings[index];
  }

  private afterStateChange(from: GameStateName, to: GameStateName): void {
    if (to === "LOCKDOWN") {
      this.timer.start();
    } else if (from === "LOCKDOWN") {
      this.timer.stop();
    }
    this.updateSequencePause();
    this.events.emit("stateChanged", { from, to });
    if (to === "LOCKDOWN") {
      this.events.emit("phaseChanged", { scenarioIndex: this.scenarioIndex, phase: this.phase });
    }
  }

  private setPhase(phase: LockdownPhase): void {
    this.machine.setPhase(phase);
    this.updateSequencePause();
    this.events.emit("phaseChanged", { scenarioIndex: this.scenarioIndex, phase });
  }

  /** The timer pauses during consequence sequences and debriefs. */
  private updateSequencePause(): void {
    const inSequence =
      this.state === "LOCKDOWN" && (this.phase === "CONSEQUENCE" || this.phase === "DEBRIEF");
    if (inSequence) {
      this.timer.pause(PAUSE_SEQUENCE);
    } else {
      this.timer.resume(PAUSE_SEQUENCE);
    }
  }

  /** Lockdown Failed (for this day): the Breach Meter filled up or the clock ran out. */
  private fail(reason: "breaches" | "timeout"): void {
    if (this.state !== "LOCKDOWN") {
      return;
    }
    this.endDay("failed", reason);
    if (this.isLastDay) {
      this.finish(this.overallEnding());
    }
    this.goTo("FAILED");
  }

  /** Records how the current day ended and announces it. */
  private endDay(ending: Ending, failReason?: "breaches" | "timeout"): void {
    const result = this.summariseDay(this.currentDay, ending, failReason);
    this.dayResults = [...this.dayResults.filter((entry) => entry.day !== result.day), result];
    this.events.emit("dayEnded", result);
  }

  private summariseDay(
    dayIndex: number,
    ending: Ending,
    failReason?: "breaches" | "timeout",
  ): DayResult {
    const scoring = this.scorings[dayIndex];
    const timer = this.timers[dayIndex];
    return {
      day: this.days[dayIndex].day,
      ending,
      failReason,
      timeLeft: timer.timeLeft,
      timeUsed: timer.timeUsed,
      xp: scoring.xp,
      breaches: scoring.breaches,
      breachedScenarios: scoring.breachedScenarios,
    };
  }

  /**
   * The ending of the whole game, from the days played:
   *   Lockdown Failed : any day failed
   *   Clean Escape    : every day escaped with 0 breaches
   *   Escaped         : every day escaped, with some breaches
   */
  private overallEnding(): Exclude<Ending, "quit"> {
    if (this.dayResults.some((result) => result.ending === "failed")) {
      return "failed";
    }
    return this.dayResults.every((result) => result.breaches === 0) ? "clean" : "escaped";
  }

  /** Records the final result of the whole game and announces it. */
  private finish(ending: Ending, failReason?: "breaches" | "timeout"): void {
    this.endingResult = this.buildResult(ending, failReason);
    this.events.emit("ended", this.endingResult);
  }

  private buildResult(ending: Ending, failReason?: "breaches" | "timeout"): EndingResult {
    const days = [...this.dayResults];
    // "Speed Escaper" needs enough time left on EVERY day, so use the smallest.
    const slowestTimeLeft = days.length > 0 ? Math.min(...days.map((day) => day.timeLeft)) : 0;
    const bonus = bonusBadges(
      {
        ending,
        breaches: this.totalBreaches,
        timeLeft: slowestTimeLeft,
        // "Reporter" needs a safe first decision in every scenario of the game.
        perfectReporter: this.scorings.every((scoring) => scoring.isPerfectReporter),
      },
      this.rules,
    );
    const failedDay = days.find((day) => day.ending === "failed");
    return {
      ending,
      failReason: failReason ?? failedDay?.failReason,
      timeLeft: this.timer.timeLeft,
      timeUsed: days.reduce((sum, day) => sum + day.timeUsed, 0),
      xp: this.totalXp,
      breaches: this.totalBreaches,
      badges: [...this.scorings.flatMap((scoring) => scoring.scenarioBadges), ...bonus],
      breachedScenarios: this.scorings.flatMap((scoring) => scoring.breachedScenarios),
      scenariosReached: this.reached.length,
      reachedScenarios: [...this.reached],
      days,
    };
  }
}
