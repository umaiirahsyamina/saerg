/**
 * Game.ts — the conductor. It owns the state machine, the timer and the scoring,
 * and applies the rules that connect them, for example:
 *
 *   "an unsafe choice adds a breach (Scoring), costs 60 s (Timer), and the third
 *    breach ends the game (state machine)".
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
  /** The game was won, lost or abandoned. */
  ended: EndingResult;
  replay: { replayNumber: number };
}

/** Everything the HUD shows, gathered in one object. */
export interface HudSnapshot {
  state: GameStateName;
  phase: LockdownPhase;
  /** 1 to 6. */
  scenarioNumber: number;
  scenarioCount: number;
  objectiveText: string;
  timeLeft: number;
  /** Under 3:00: show the timer in red. */
  timerLow: boolean;
  /** True while the countdown is actually moving. */
  timerRunning: boolean;
  digits: (number | null)[];
  breaches: number;
  maxBreaches: number;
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

export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly scenarios: ScenarioInfo[];

  private readonly machine: GameStateMachine;
  private timerInstance!: Timer;
  private scoringInstance!: Scoring;

  /** True after an unsafe choice, until the retry begins. */
  private retryPending = false;
  private scenariosReached = 0;
  /** Seconds since the current scenario's object was first used (for analytics). */
  private scenarioSeconds = 0;
  private endingResult: EndingResult | null = null;
  private replays = 0;
  private menuPaused = false;

  constructor(
    scenarios: ScenarioInfo[],
    readonly rules: Rules = RULES,
  ) {
    this.scenarios = [...scenarios].sort((a, b) => a.order - b.order);
    this.machine = new GameStateMachine(this.scenarios.length);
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
    return this.scenarios[this.machine.scenarioIndex];
  }

  get timer(): Timer {
    return this.timerInstance;
  }

  get scoring(): Scoring {
    return this.scoringInstance;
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
      scenarioCount: this.scenarios.length,
      objectiveText: this.currentScenario.objectiveText,
      timeLeft: this.timer.timeLeft,
      timerLow: this.timer.isLow,
      timerRunning: this.timer.isStarted && !this.timer.isPaused,
      digits: scoring.digits,
      breaches: scoring.breaches,
      maxBreaches: this.rules.maxBreaches,
      xp: scoring.xp,
      hintsLeft: scoring.hintsLeft,
      hintCost: this.rules.hintCostSeconds,
      canHint: this.canHint,
      scenarioBadges: this.scenarios.map((scenario) => ({
        name: scenario.badge,
        earned: scoring.scenarioBadges.includes(scenario.badge),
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

  /** TUTORIAL → LOCKDOWN: the 20:00 countdown starts. */
  startLockdown(): void {
    this.goTo("LOCKDOWN");
  }

  /** EXIT_SEQUENCE → ENDING, once the door-opening sequence has played. */
  finishExitSequence(): void {
    this.goTo("ENDING");
  }

  /** FAILED → ENDING, once the failure sequence has played. */
  finishFailure(): void {
    this.goTo("ENDING");
  }

  /** ENDING → POST_QUIZ, or straight to THANKS on a replay (quizzes are skipped). */
  continueAfterEnding(): void {
    this.goTo(this.isReplay ? "THANKS" : "POST_QUIZ");
  }

  /** Pause menu → Quit: record the result and go to THANKS. */
  quit(): void {
    if (!this.isPlayable) {
      return;
    }
    this.setPaused(false);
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
    if (this.currentScenario.locationObjectId === objectId) {
      return "current";
    }
    const isLater = this.scenarios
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
    const firstTime = this.scenariosReached <= this.scenarioIndex;
    this.scenariosReached = Math.max(this.scenariosReached, this.scenarioIndex + 1);
    if (firstTime) {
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
      // "The 3rd breach ends the game immediately."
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
   *  - last scenario   → EXIT_CODE (type the six digits)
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
   * The player typed a code on the exit keypad.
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
    this.finish(ending ?? "escaped");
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
    this.machine.debugForce(to, to === "LOCKDOWN" ? 0 : this.scenarioIndex);
    if ((to === "ENDING" || to === "FAILED") && !this.endingResult) {
      // Arriving at the ending without playing: report the current standing.
      const ending = determineEnding({
        allDigitsEarned: this.scoring.allDigitsEarned,
        breaches: this.scoring.breaches,
        timeLeft: this.timer.timeLeft,
        maxBreaches: this.rules.maxBreaches,
      });
      this.endingResult = this.buildResult(ending ?? "failed", ending ? undefined : "timeout");
    }
    this.afterStateChange(from, to);
  }

  /** Jump into LOCKDOWN at a scenario (0–5). Earlier digits are granted with no XP or badge. */
  debugJumpToScenario(index: number): void {
    const from = this.state;
    this.machine.debugForce("LOCKDOWN", index);
    this.scenarios
      .slice(0, this.scenarioIndex)
      .filter((scenario) => !this.scoring.isComplete(scenario.id))
      .forEach((scenario) => this.scoring.debugGrantDigit(scenario.id));
    this.retryPending = false;
    this.endingResult = null;
    this.afterStateChange(from, "LOCKDOWN");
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

  /** Fresh timer and scoring for a new playthrough. */
  private newRun(): void {
    this.timerInstance = new Timer(this.rules.timerSeconds, this.rules.warningSeconds, {
      onWarning: (timeLeft) => this.events.emit("timerWarning", { timeLeft }),
      onExpire: () => this.fail("timeout"),
    });
    this.scoringInstance = new Scoring(this.scenarios, this.rules);
    this.retryPending = false;
    this.scenariosReached = 0;
    this.endingResult = null;
    if (this.menuPaused) {
      this.timerInstance.pause(PAUSE_MENU);
    }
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

  /** Lockdown Failed: the Breach Meter filled up or the clock ran out. */
  private fail(reason: "breaches" | "timeout"): void {
    if (this.state !== "LOCKDOWN") {
      return;
    }
    this.finish("failed", reason);
    this.goTo("FAILED");
  }

  /** Records the final result and announces it. */
  private finish(ending: Ending, failReason?: "breaches" | "timeout"): void {
    this.endingResult = this.buildResult(ending, failReason);
    this.events.emit("ended", this.endingResult);
  }

  private buildResult(ending: Ending, failReason?: "breaches" | "timeout"): EndingResult {
    const scoring = this.scoring;
    const bonus = bonusBadges(
      {
        ending,
        breaches: scoring.breaches,
        timeLeft: this.timer.timeLeft,
        perfectReporter: scoring.isPerfectReporter,
      },
      this.rules,
    );
    return {
      ending,
      failReason,
      timeLeft: this.timer.timeLeft,
      timeUsed: this.timer.timeUsed,
      xp: scoring.xp,
      breaches: scoring.breaches,
      badges: [...scoring.scenarioBadges, ...bonus],
      breachedScenarios: scoring.breachedScenarios,
      scenariosReached: Math.max(this.scenariosReached, 0),
    };
  }
}
