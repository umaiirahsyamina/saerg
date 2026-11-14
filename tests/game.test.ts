import { describe, expect, it, vi } from "vitest";

import { Game } from "../src/core/Game";
import { GAME_STATES, GameStateMachine } from "../src/core/GameState";
import { BONUS_BADGES } from "../src/core/rules";
import type { Outcome } from "../src/core/types";
import { SCENARIOS } from "./helpers";

/** A game that has gone through the opening screens and just entered LOCKDOWN. */
function gameInLockdown(): Game {
  const game = new Game(SCENARIOS);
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

describe("GameStateMachine", () => {
  it("follows the full flow from BOOT to THANKS", () => {
    const machine = new GameStateMachine(6);
    const flow = [
      "CONSENT",
      "TITLE",
      "PRE_QUIZ",
      "INTRO",
      "TUTORIAL",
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
    const machine = new GameStateMachine(6);
    expect(() => machine.go("LOCKDOWN")).toThrow();
    expect(machine.canGo("TITLE")).toBe(false);
    expect(machine.current).toBe("BOOT");
  });

  it("allows LOCKDOWN → FAILED → ENDING", () => {
    const machine = new GameStateMachine(6);
    machine.debugForce("LOCKDOWN");
    machine.go("FAILED");
    machine.go("ENDING");
    expect(machine.current).toBe("ENDING");
  });

  it("allows the replay loop THANKS → INTRO", () => {
    const machine = new GameStateMachine(6);
    machine.debugForce("THANKS");
    expect(machine.canGo("INTRO")).toBe(true);
    expect(machine.canGo("CONSENT")).toBe(false);
  });

  it("walks a scenario through its phases", () => {
    const machine = new GameStateMachine(6);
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
    const machine = new GameStateMachine(6);
    machine.debugForce("LOCKDOWN");
    expect(() => machine.setPhase("DEBRIEF")).toThrow(); // must INTERACT first
    expect(() => machine.nextScenario()).toThrow(); // only after a CLUE
  });

  it("has no phases outside LOCKDOWN", () => {
    const machine = new GameStateMachine(6);
    expect(machine.canSetPhase("INTERACT")).toBe(false);
  });

  it("lists every state exactly once", () => {
    expect(new Set(GAME_STATES).size).toBe(GAME_STATES.length);
  });
});

describe("Game: timer and lockdown", () => {
  it("the timer starts only when the lockdown begins", () => {
    const game = new Game(SCENARIOS);
    game.debugJumpToState("TUTORIAL");
    game.tick(30);
    expect(game.timer.timeLeft).toBe(1200);
    game.startLockdown();
    game.tick(30);
    expect(game.timer.timeLeft).toBe(1170);
  });

  it("pauses for the pause menu", () => {
    const game = gameInLockdown();
    game.setPaused(true);
    game.tick(10);
    expect(game.timer.timeLeft).toBe(1200);
    game.setPaused(false);
    game.tick(10);
    expect(game.timer.timeLeft).toBe(1190);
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
    expect(game.timer.timeLeft).toBe(1140);
    game.finishDebrief();
    game.tick(10);
    expect(game.timer.timeLeft).toBe(1130);
  });

  it("announces the 3:00 warning", () => {
    const game = gameInLockdown();
    const onWarning = vi.fn();
    game.events.on("timerWarning", onWarning);
    game.tick(1020);
    expect(onWarning).toHaveBeenCalledTimes(1);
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
    expect(game.currentScenario.id).toBe("smishing");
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
    const game = new Game(SCENARIOS);
    game.debugJumpToState("TUTORIAL");
    expect(game.checkInteraction("usbDrive")).toBe("none");
  });

  it("the last scenario leads to the exit keypad instead of a clue", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 5; i++) {
      completeScenario(game, "safe");
    }
    game.beginInteraction();
    game.resolveOutcome("safe");
    game.finishDebrief();
    expect(game.phase).toBe("EXIT_CODE");
  });
});

describe("Game: hints", () => {
  it("a hint costs 30 s and one of the three hints", () => {
    const game = gameInLockdown();
    const hint = game.useHint();
    expect(hint).toMatchObject({ flagId: "phishing-sender", hintsLeft: 2 });
    expect(game.timer.timeLeft).toBe(1170);
  });

  it("is refused once all three are used, and then costs nothing", () => {
    const game = gameInLockdown();
    game.useHint();
    game.useHint();
    game.useHint();
    expect(game.snapshot().canHint).toBe(false);
    expect(game.useHint()).toBeNull();
    expect(game.timer.timeLeft).toBe(1110);
  });

  it("is not available in the tutorial, during a debrief, or while paused", () => {
    const tutorial = new Game(SCENARIOS);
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

  it("a hint that uses the last seconds ends the game", () => {
    const game = gameInLockdown();
    game.debugSetTimeLeft(20);
    game.useHint();
    expect(game.state).toBe("FAILED");
    expect(game.result).toMatchObject({ ending: "failed", failReason: "timeout" });
  });
});

describe("Game: endings", () => {
  it("Clean Escape: all six safe, correct code, 0 breaches", () => {
    const game = gameInLockdown();
    const onEnded = vi.fn();
    game.events.on("ended", onEnded);
    for (let i = 0; i < 6; i++) {
      completeScenario(game, "safe");
    }
    expect(game.submitExitCode("471936")).toBe(true);
    expect(game.state).toBe("EXIT_SEQUENCE");
    expect(game.result).toMatchObject({ ending: "clean", xp: 600, breaches: 0 });
    // 6 scenario badges + Clean Escape + Speed Escaper + Reporter = all 9.
    expect(game.result?.badges).toHaveLength(9);
    expect(onEnded).toHaveBeenCalledTimes(1);
    game.finishExitSequence();
    expect(game.state).toBe("ENDING");
  });

  it("Escaped: all digits with 1 or 2 breaches", () => {
    const game = gameInLockdown();
    breachOnce(game);
    game.resolveOutcome("safe"); // retry
    game.finishDebrief();
    game.finishClue();
    for (let i = 0; i < 5; i++) {
      completeScenario(game, "partly");
    }
    expect(game.submitExitCode("471936")).toBe(true);
    expect(game.result).toMatchObject({
      ending: "escaped",
      breaches: 1,
      xp: 50 + 5 * 50,
      breachedScenarios: ["phishing"],
    });
    expect(game.result?.badges).not.toContain(BONUS_BADGES.cleanEscape);
    expect(game.result?.badges).not.toContain(BONUS_BADGES.reporter);
  });

  it("Lockdown Failed: the 3rd breach ends the game immediately", () => {
    const game = gameInLockdown();
    breachOnce(game);
    breachOnce(game);
    breachOnce(game);
    expect(game.state).toBe("FAILED");
    expect(game.result).toMatchObject({
      ending: "failed",
      failReason: "breaches",
      breaches: 3,
      scenariosReached: 1,
    });
    game.finishFailure();
    expect(game.state).toBe("ENDING");
  });

  it("Lockdown Failed: the timer reaches 00:00", () => {
    const game = gameInLockdown();
    game.tick(1200);
    expect(game.state).toBe("FAILED");
    expect(game.result).toMatchObject({ ending: "failed", failReason: "timeout", timeLeft: 0 });
  });

  it("Lockdown Failed: a breach penalty takes the last seconds", () => {
    const game = gameInLockdown();
    game.debugSetTimeLeft(45);
    game.beginInteraction();
    game.resolveOutcome("unsafe");
    expect(game.state).toBe("FAILED");
    expect(game.result).toMatchObject({ failReason: "timeout", breaches: 1 });
  });

  it("no bonus badges for a failed game", () => {
    const game = gameInLockdown();
    completeScenario(game, "safe");
    game.tick(2000);
    expect(game.result?.badges).toEqual(["Phish Finder"]);
  });

  it("Speed Escaper is missed when 8:00 or less is left", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 6; i++) {
      completeScenario(game, "safe");
    }
    game.debugSetTimeLeft(480);
    game.submitExitCode("471936");
    expect(game.result?.ending).toBe("clean");
    expect(game.result?.badges).not.toContain(BONUS_BADGES.speedEscaper);
    expect(game.result?.badges).toContain(BONUS_BADGES.cleanEscape);
  });

  it("a wrong exit code is rejected and can be retried", () => {
    const game = gameInLockdown();
    for (let i = 0; i < 6; i++) {
      completeScenario(game, "safe");
    }
    expect(game.submitExitCode("123456")).toBe(false);
    expect(game.state).toBe("LOCKDOWN");
    expect(game.submitExitCode("471936")).toBe(true);
  });

  it("the exit code cannot be entered before the keypad phase", () => {
    const game = gameInLockdown();
    expect(game.submitExitCode("471936")).toBe(false);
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

  it("replay starts a fresh run at INTRO and skips the quizzes afterwards", () => {
    const game = gameInLockdown();
    completeScenario(game, "safe");
    game.quit();
    const onReplay = vi.fn();
    game.events.on("replay", onReplay);
    game.replay();
    expect(game.state).toBe("INTRO");
    expect(game.isReplay).toBe(true);
    expect(onReplay).toHaveBeenCalledWith({ replayNumber: 1 });
    expect(game.scoring.xp).toBe(0);
    expect(game.timer.timeLeft).toBe(1200);
    expect(game.result).toBeNull();

    game.debugJumpToState("ENDING");
    game.continueAfterEnding();
    expect(game.state).toBe("THANKS");
  });

  it("the first playthrough goes from ENDING to the post-quiz", () => {
    const game = new Game(SCENARIOS);
    game.debugJumpToState("ENDING");
    game.continueAfterEnding();
    expect(game.state).toBe("POST_QUIZ");
  });
});

describe("Game: debug helpers", () => {
  it("jumping to a scenario grants the earlier digits without XP", () => {
    const game = new Game(SCENARIOS);
    game.debugJumpToScenario(3);
    expect(game.state).toBe("LOCKDOWN");
    expect(game.currentScenario.id).toBe("baiting");
    expect(game.scoring.digits).toEqual([4, 7, 1, null, null, null]);
    expect(game.scoring.xp).toBe(0);
    expect(game.timer.isStarted).toBe(true);
  });

  it("adding a third breach fails the lockdown", () => {
    const game = gameInLockdown();
    game.debugAddBreach();
    game.debugAddBreach();
    expect(game.state).toBe("LOCKDOWN");
    game.debugAddBreach();
    expect(game.state).toBe("FAILED");
  });

  it("the HUD snapshot reflects the current standing", () => {
    const game = gameInLockdown();
    completeScenario(game, "safe");
    game.tick(1025);
    expect(game.snapshot()).toMatchObject({
      state: "LOCKDOWN",
      scenarioNumber: 2,
      scenarioCount: 6,
      objectiveText: SCENARIOS[1].objectiveText,
      timerLow: true,
      timerRunning: true,
      digits: [4, null, null, null, null, null],
      breaches: 0,
      maxBreaches: 3,
      xp: 100,
      hintsLeft: 3,
      canHint: true,
    });
  });
});
