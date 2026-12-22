import { describe, expect, it, vi } from "vitest";

import { Game } from "../src/core/Game";
import { GAME_STATES, GameStateMachine } from "../src/core/GameState";
import { BONUS_BADGES, RULES } from "../src/core/rules";
import type { Outcome } from "../src/core/types";
import { DAYS, SCENARIOS } from "./helpers";

/** Day 1: phishing (4), baiting (9), tailgating (3). Day 2: smishing (7), vishing (1), shoulder surfing (6). */
const DAY1_CODE = "493";
const DAY2_CODE = "716";

/** A new game with the real scenarios and days. */
function newGame(): Game {
  return new Game(SCENARIOS, RULES, DAYS);
}

/** A game that has gone through the opening screens and just entered the Day 1 LOCKDOWN. */
function gameInLockdown(): Game {
  const game = newGame();
  for (const state of ["CONSENT", "TITLE", "PRE_QUIZ", "INTRO", "TUTORIAL"] as const) {
    game.goTo(state);
  }
  game.startLockdown();
  return game;
}

/** Plays the current scenario to the end with one decision (which must not be unsafe). */
function completeScenario(game: Game, outcome: Exclude<Outcome, "unsafe">): void {
  game.beginInteraction();
  game.resolveOutcome(outcome);
  game.finishDebrief();
  if (game.phase === "CLUE") {
    game.finishClue();
  }
}

/** Makes one unsafe choice and returns to the retry point. */
function breachOnce(game: Game): void {
  if (game.phase === "EXPLORE") {
    game.beginInteraction();
  }
  game.resolveOutcome("unsafe");
  if (game.state === "LOCKDOWN") {
    game.finishConsequence();
    game.finishDebrief(); // back to INTERACT for the retry
  }
}

/** Plays the current day's three scenarios with the same outcome and types its code. */
function playDay(game: Game, outcome: Exclude<Outcome, "unsafe">, code: string): void {
  for (let i = 0; i < 3; i++) {
    completeScenario(game, outcome);
  }
  expect(game.submitExitCode(code)).toBe(true);
}

/** From the end of Day 1 (EXIT_SEQUENCE or FAILED) into the Day 2 LOCKDOWN. */
function goToDay2(game: Game): void {
  if (game.state === "EXIT_SEQUENCE") {
    game.finishExitSequence();
  } else {
    game.finishFailure();
  }
  expect(game.state).toBe("DAY_BREAK");
  game.startNextDay();
  expect(game.state).toBe("DAY_INTRO");
  game.startLockdown();
  expect(game.state).toBe("LOCKDOWN");
}

describe("GameStateMachine", () => {
  it("follows the full flow from BOOT to THANKS over two days", () => {
    const machine = new GameStateMachine(3);
    const flow = [
      "CONSENT",
      "TITLE",
      "PRE_QUIZ",
      "INTRO",
      "TUTORIAL",
      "LOCKDOWN",
      "EXIT_SEQUENCE",
      "DAY_BREAK",
      "DAY_INTRO",
      "LOCKDOWN",
      "EXIT_SEQUENCE",
      "ENDING",
      "POST_QUIZ",
      "FEEDBACK",
      "THANKS",
    ] as const;
    for (const state of flow) {
      machine.go(state);
      expect(machine.current).toBe(state);
    }
  });

  it("rejects illegal moves", () => {
    const machine = new GameStateMachine(3);
    expect(() => machine.go("LOCKDOWN")).toThrow();
    expect(machine.canGo("TITLE")).toBe(false);
    expect(machine.current).toBe("BOOT");
  });

  it("allows LOCKDOWN → FAILED → DAY_BREAK (Day 1) or ENDING (Day 2)", () => {
    const machine = new GameStateMachine(3);
    machine.debugForce("LOCKDOWN");
    machine.go("FAILED");
    expect(machine.canGo("DAY_BREAK")).toBe(true);
    machine.go("ENDING");
    expect(machine.current).toBe("ENDING");
  });

  it("allows the replay loop THANKS → INTRO", () => {
    const machine = new GameStateMachine(3);
    machine.debugForce("THANKS");
    expect(machine.canGo("INTRO")).toBe(true);
    expect(machine.canGo("CONSENT")).toBe(false);
  });

  it("walks a scenario through its phases", () => {
    const machine = new GameStateMachine(3);
    machine.debugForce("LOCKDOWN");
    expect(machine.phase).toBe("EXPLORE");
    machine.setPhase("INTERACT");
    machine.setPhase("CONSEQUENCE");
    machine.setPhase("DEBRIEF");
    machine.setPhase("INTERACT"); // retry
    machine.setPhase("DEBRIEF");
    machine.setPhase("CLUE");
    machine.nextScenario();
    expect(machine.scenarioIndex).toBe(1);
    expect(machine.phase).toBe("EXPLORE");
  });

  it("rejects illegal phase moves", () => {
    const machine = new GameStateMachine(3);
    machine.debugForce("LOCKDOWN");
    expect(() => machine.setPhase("DEBRIEF")).toThrow(); // must INTERACT first
    expect(() => machine.nextScenario()).toThrow(); // only after a CLUE
  });

  it("has no phases outside LOCKDOWN", () => {
    const machine = new GameStateMachine(3);
    expect(machine.canSetPhase("INTERACT")).toBe(false);
  });

  it("lists every state exactly once", () => {
    expect(new Set(GAME_STATES).size).toBe(GAME_STATES.length);
  });
});

describe("Game: days", () => {
  it("splits the six scenarios into two days of three", () => {
    const game = newGame();
    expect(game.days.map((day) => day.day)).toEqual([1, 2]);
    expect(game.dayScenarios.map((scenario) => scenario.id)).toEqual([
      "phishing",
      "baiting",
      "tailgating",
    ]);
    expect(game.scenarios.map((scenario) => scenario.id)).toEqual([
      "phishing",
      "baiting",
      "tailgating",
      "smishing",
      "vishing",
      "shoulderSurfing",
    ]);
  });

  it("Day 1 ends at DAY_BREAK, and Day 2 starts fresh: timer, Breach Meter, hints, code", () => {
    const game = gameInLockdown();
    const onDayEnded = vi.fn();
    const onEnded = vi.fn();
    game.events.on("dayEnded", onDayEnded);
    game.events.on("ended", onEnded);

    breachOnce(game);
    game.resolveOutcome("safe"); // retry
    game.finishDebrief();
    game.finishClue();
    game.useHint();
    completeScenario(game, "safe");
    completeScenario(game, "safe");
    expect(game.submitExitCode(DAY1_CODE)).toBe(true);
    expect(onDayEnded).toHaveBeenCalledWith(
      expect.objectContaining({ day: 1, ending: "escaped", breaches: 1, xp: 250 }),
    );
    expect(onEnded).not.toHaveBeenCalled(); // the game is not over yet
    expect(game.result).toBeNull();

    goToDay2(game);
    expect(game.dayIndex).toBe(1);
    expect(game.currentScenario.id).toBe("smishing");
    expect(game.timer.timeLeft).toBe(RULES.timerSeconds);
    expect(game.timer.isStarted).toBe(true);
    expect(game.scoring.breaches).toBe(0);
    expect(game.scoring.hintsLeft).toBe(RULES.hints);
    expect(game.scoring.digits).toEqual([null, null, null]);
    // XP carries over.
    expect(game.totalXp).toBe(250);
    expect(game.snapshot()).toMatchObject({ day: 2, dayCount: 2, xp: 250, scenarioNumber: 1 });
  });

  it("a failed Day 1 still continues to Day 2", () => {
    const game = gameInLockdown();
    breachOnce(game);
    breachOnce(game);
    expect(game.state).toBe("FAILED");
    expect(game.result).toBeNull();
    expect(game.dayHistory[0]).toMatchObject({ day: 1, ending: "failed", failReason: "breaches" });
    goToDay2(game);
    expect(game.currentScenario.id).toBe("smishing");
  });

  it("the Day 1 code is typed at the exit keypad, not at the last scenario's object", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 3; i++) {
      completeScenario(game, "safe");
    }
    expect(game.phase).toBe("EXIT_CODE");
    expect(game.checkInteraction("badgeReader")).toBe("none");
    expect(game.checkInteraction("exitKeypad")).toBe("current");
  });

  it("the Day 2 code is typed on the keypad by the pantry door", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    goToDay2(game);
    for (let i = 0; i < 3; i++) {
      completeScenario(game, "safe");
    }
    expect(game.checkInteraction("pantryKeypad")).toBe("current");
    expect(game.checkInteraction("pantryLaptop")).toBe("none");
    expect(game.submitExitCode(DAY1_CODE)).toBe(false);
    expect(game.submitExitCode(DAY2_CODE)).toBe(true);
  });

  it("Day 1 objects are not scenario objects on Day 2", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    goToDay2(game);
    expect(game.checkInteraction("usbDrive")).toBe("none");
    expect(game.checkInteraction("pantryPhone")).toBe("current");
  });
});

describe("Game: timer and lockdown", () => {
  it("the timer starts only when the lockdown begins", () => {
    const game = newGame();
    game.debugJumpToState("TUTORIAL");
    game.tick(30);
    expect(game.timer.timeLeft).toBe(600);
    game.startLockdown();
    game.tick(30);
    expect(game.timer.timeLeft).toBe(570);
  });

  it("pauses for the pause menu", () => {
    const game = gameInLockdown();
    game.setPaused(true);
    game.tick(10);
    expect(game.timer.timeLeft).toBe(600);
    game.setPaused(false);
    game.tick(10);
    expect(game.timer.timeLeft).toBe(590);
  });

  it("pauses during the consequence and debrief, then runs again", () => {
    const game = gameInLockdown();
    game.beginInteraction();
    game.resolveOutcome("unsafe");
    expect(game.phase).toBe("CONSEQUENCE");
    game.tick(10);
    game.finishConsequence();
    expect(game.phase).toBe("DEBRIEF");
    game.tick(10);
    // Only the 60 s penalty has been taken; the 20 s of sequences did not count.
    expect(game.timer.timeLeft).toBe(540);
    game.finishDebrief();
    game.tick(10);
    expect(game.timer.timeLeft).toBe(530);
  });

  it("announces the 2:00 warning", () => {
    const game = gameInLockdown();
    const onWarning = vi.fn();
    game.events.on("timerWarning", onWarning);
    game.tick(480);
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it("the timer does not run between the days", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    game.finishExitSequence();
    game.tick(100);
    game.startNextDay();
    game.tick(100);
    expect(game.timer.timeLeft).toBe(600);
  });
});

describe("Game: scenario flow", () => {
  it("a safe choice goes INTERACT → DEBRIEF → CLUE → next scenario", () => {
    const game = gameInLockdown();
    expect(game.beginInteraction()).toBe(true); // first use → scenario_start
    game.resolveOutcome("safe");
    expect(game.phase).toBe("DEBRIEF");
    game.finishDebrief();
    expect(game.phase).toBe("CLUE");
    game.finishClue();
    expect(game.scenarioIndex).toBe(1);
    expect(game.phase).toBe("EXPLORE");
    expect(game.currentScenario.id).toBe("baiting");
  });

  it("an unsafe choice goes through CONSEQUENCE and DEBRIEF back to INTERACT", () => {
    const game = gameInLockdown();
    game.beginInteraction();
    const result = game.resolveOutcome("unsafe");
    expect(result.breachCount).toBe(1);
    game.finishConsequence();
    game.finishDebrief();
    expect(game.phase).toBe("INTERACT");
    expect(game.scenarioIndex).toBe(0);
    // The retry is worth less and earns no badge.
    expect(game.resolveOutcome("safe")).toMatchObject({ xpAwarded: 50, badgeAwarded: null });
  });

  it("reports scenario_start only the first time an object is used", () => {
    const game = gameInLockdown();
    expect(game.beginInteraction()).toBe(true);
    game.cancelInteraction();
    expect(game.beginInteraction()).toBe(false);
  });

  it("enforces the fixed order of scenario objects", () => {
    const game = gameInLockdown();
    const onWrongOrder = vi.fn();
    game.events.on("wrongOrder", onWrongOrder);
    expect(game.checkInteraction("laptop")).toBe("current");
    expect(game.checkInteraction("usbDrive")).toBe("later");
    expect(game.checkInteraction("printer")).toBe("none");
    expect(onWrongOrder).toHaveBeenCalledWith({ objectId: "usbDrive" });
  });

  it("does not treat scenario objects specially outside the lockdown", () => {
    const game = newGame();
    game.debugJumpToState("TUTORIAL");
    expect(game.checkInteraction("usbDrive")).toBe("none");
  });

  it("the day's last scenario leads to the keypad instead of a clue", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 2; i++) {
      completeScenario(game, "safe");
    }
    game.beginInteraction();
    game.resolveOutcome("safe");
    game.finishDebrief();
    expect(game.phase).toBe("EXIT_CODE");
  });
});

describe("Game: hints", () => {
  it("a hint costs 30 s and one of the day's two hints", () => {
    const game = gameInLockdown();
    const hint = game.useHint();
    expect(hint).toMatchObject({ flagId: "phishing-sender", hintsLeft: 1 });
    expect(game.timer.timeLeft).toBe(570);
  });

  it("is refused once both are used, and then costs nothing", () => {
    const game = gameInLockdown();
    game.useHint();
    game.useHint();
    expect(game.snapshot().canHint).toBe(false);
    expect(game.useHint()).toBeNull();
    expect(game.timer.timeLeft).toBe(540);
  });

  it("is not available in the tutorial, during a debrief, or while paused", () => {
    const tutorial = newGame();
    tutorial.debugJumpToState("TUTORIAL");
    expect(tutorial.useHint()).toBeNull();

    const game = gameInLockdown();
    game.setPaused(true);
    expect(game.useHint()).toBeNull();
    game.setPaused(false);
    game.beginInteraction();
    game.resolveOutcome("safe");
    expect(game.phase).toBe("DEBRIEF");
    expect(game.useHint()).toBeNull();
  });

  it("a hint that uses the last seconds ends the day", () => {
    const game = gameInLockdown();
    game.debugSetTimeLeft(20);
    game.useHint();
    expect(game.state).toBe("FAILED");
    expect(game.dayHistory[0]).toMatchObject({ ending: "failed", failReason: "timeout" });
  });
});

describe("Game: endings (over both days)", () => {
  it("Clean Escape: all six safe, both codes, 0 breaches", () => {
    const game = gameInLockdown();
    const onEnded = vi.fn();
    game.events.on("ended", onEnded);
    playDay(game, "safe", DAY1_CODE);
    expect(game.state).toBe("EXIT_SEQUENCE");
    goToDay2(game);
    playDay(game, "safe", DAY2_CODE);
    expect(game.state).toBe("EXIT_SEQUENCE");
    expect(game.result).toMatchObject({ ending: "clean", xp: 600, breaches: 0 });
    expect(game.result?.days.map((day) => day.ending)).toEqual(["clean", "clean"]);
    // 6 scenario badges + Clean Escape + Speed Escaper + Reporter = all 9.
    expect(game.result?.badges).toHaveLength(9);
    expect(onEnded).toHaveBeenCalledTimes(1);
    game.finishExitSequence();
    expect(game.state).toBe("ENDING");
  });

  it("Escaped: all digits on both days, with some breaches", () => {
    const game = gameInLockdown();
    breachOnce(game);
    game.resolveOutcome("safe"); // retry
    game.finishDebrief();
    game.finishClue();
    completeScenario(game, "partly");
    completeScenario(game, "partly");
    expect(game.submitExitCode(DAY1_CODE)).toBe(true);
    goToDay2(game);
    playDay(game, "partly", DAY2_CODE);
    expect(game.result).toMatchObject({
      ending: "escaped",
      breaches: 1,
      xp: 50 + 5 * 50,
      breachedScenarios: ["phishing"],
    });
    expect(game.result?.badges).not.toContain(BONUS_BADGES.cleanEscape);
    expect(game.result?.badges).not.toContain(BONUS_BADGES.reporter);
  });

  it("Lockdown Failed: the second breach of a day ends that day immediately", () => {
    const game = gameInLockdown();
    breachOnce(game);
    breachOnce(game);
    expect(game.state).toBe("FAILED");
    goToDay2(game);
    playDay(game, "safe", DAY2_CODE);
    // A clean Day 2 cannot make up for a failed Day 1.
    expect(game.result).toMatchObject({
      ending: "failed",
      failReason: "breaches",
      breaches: 2,
      scenariosReached: 4,
      reachedScenarios: ["phishing", "smishing", "vishing", "shoulderSurfing"],
    });
    expect(game.result?.badges).not.toContain(BONUS_BADGES.cleanEscape);
  });

  it("Lockdown Failed on Day 2 goes straight to the ending", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    goToDay2(game);
    game.tick(600);
    expect(game.state).toBe("FAILED");
    expect(game.result).toMatchObject({ ending: "failed", failReason: "timeout", timeLeft: 0 });
    game.finishFailure();
    expect(game.state).toBe("ENDING");
  });

  it("Lockdown Failed: a breach penalty takes the last seconds", () => {
    const game = gameInLockdown();
    game.debugSetTimeLeft(45);
    game.beginInteraction();
    game.resolveOutcome("unsafe");
    expect(game.state).toBe("FAILED");
    expect(game.dayHistory[0]).toMatchObject({ failReason: "timeout", breaches: 1 });
  });

  it("no bonus badges for a failed game", () => {
    const game = gameInLockdown();
    completeScenario(game, "safe");
    game.tick(2000);
    goToDay2(game);
    game.tick(2000);
    expect(game.result?.badges).toEqual(["Phish Finder"]);
  });

  it("Speed Escaper is missed when 4:00 or less is left on either day", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 3; i++) {
      completeScenario(game, "safe");
    }
    game.debugSetTimeLeft(240);
    game.submitExitCode(DAY1_CODE);
    goToDay2(game);
    playDay(game, "safe", DAY2_CODE);
    expect(game.result?.ending).toBe("clean");
    expect(game.result?.badges).not.toContain(BONUS_BADGES.speedEscaper);
    expect(game.result?.badges).toContain(BONUS_BADGES.cleanEscape);
  });

  it("a wrong exit code is rejected and can be retried", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 3; i++) {
      completeScenario(game, "safe");
    }
    expect(game.submitExitCode("123")).toBe(false);
    expect(game.state).toBe("LOCKDOWN");
    expect(game.submitExitCode(DAY1_CODE)).toBe(true);
  });

  it("the exit code cannot be entered before the keypad phase", () => {
    const game = gameInLockdown();
    expect(game.submitExitCode(DAY1_CODE)).toBe(false);
  });
});

describe("Game: quit and replay", () => {
  it("quitting records ending 'quit' and goes to THANKS", () => {
    const game = gameInLockdown();
    const onEnded = vi.fn();
    game.events.on("ended", onEnded);
    game.setPaused(true);
    game.quit();
    expect(game.state).toBe("THANKS");
    expect(onEnded).toHaveBeenCalledWith(expect.objectContaining({ ending: "quit" }));
    expect(game.isPaused).toBe(false);
  });

  it("quitting from the DAY_BREAK screen also records 'quit'", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    game.finishExitSequence();
    game.quit();
    expect(game.state).toBe("THANKS");
    expect(game.result).toMatchObject({ ending: "quit", xp: 300 });
  });

  it("replay starts a fresh run on Day 1 at INTRO and skips the quizzes afterwards", () => {
    const game = gameInLockdown();
    playDay(game, "safe", DAY1_CODE);
    goToDay2(game);
    completeScenario(game, "safe");
    game.quit();
    const onReplay = vi.fn();
    game.events.on("replay", onReplay);
    game.replay();
    expect(game.state).toBe("INTRO");
    expect(game.isReplay).toBe(true);
    expect(game.dayIndex).toBe(0);
    expect(onReplay).toHaveBeenCalledWith({ replayNumber: 1 });
    expect(game.totalXp).toBe(0);
    expect(game.timer.timeLeft).toBe(600);
    expect(game.result).toBeNull();
    expect(game.dayHistory).toEqual([]);

    game.debugJumpToState("ENDING");
    game.continueAfterEnding();
    expect(game.state).toBe("THANKS");
  });

  it("the first playthrough goes from ENDING to the post-quiz", () => {
    const game = newGame();
    game.debugJumpToState("ENDING");
    game.continueAfterEnding();
    expect(game.state).toBe("POST_QUIZ");
  });
});

describe("Game: debug helpers", () => {
  it("jumping to a scenario grants the day's earlier digits without XP", () => {
    const game = newGame();
    game.debugJumpToScenario(2);
    expect(game.state).toBe("LOCKDOWN");
    expect(game.currentScenario.id).toBe("tailgating");
    expect(game.scoring.digits).toEqual([4, 9, null]);
    expect(game.scoring.xp).toBe(0);
    expect(game.timer.isStarted).toBe(true);
  });

  it("jumping to a Day 2 scenario moves to Day 2", () => {
    const game = newGame();
    game.debugJumpToScenario(4);
    expect(game.dayIndex).toBe(1);
    expect(game.currentScenario.id).toBe("vishing");
    expect(game.scoring.digits).toEqual([7, null, null]);
    expect(game.dayHistory).toHaveLength(1); // Day 1 counts as played
  });

  it("adding a second breach fails the day's lockdown", () => {
    const game = gameInLockdown();
    game.debugAddBreach();
    expect(game.state).toBe("LOCKDOWN");
    game.debugAddBreach();
    expect(game.state).toBe("FAILED");
  });

  it("the HUD snapshot reflects the current standing", () => {
    const game = gameInLockdown();
    completeScenario(game, "safe");
    game.tick(485);
    expect(game.snapshot()).toMatchObject({
      state: "LOCKDOWN",
      scenarioNumber: 2,
      scenarioCount: 3,
      day: 1,
      dayCount: 2,
      objectiveText: game.dayScenarios[1].objectiveText,
      timerLow: true,
      timerRunning: true,
      digits: [4, null, null],
      breaches: 0,
      maxBreaches: 2,
      xp: 100,
      hintsLeft: 2,
      canHint: true,
    });
  });
});
