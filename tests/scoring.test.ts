import { describe, expect, it } from "vitest";

import { BONUS_BADGES, RULES } from "../src/core/rules";
import { bonusBadges, determineEnding, Scoring } from "../src/core/Scoring";
import { IDS, SCENARIOS } from "./helpers";

/**
 * A score sheet over all six scenarios. In the game each day has its own sheet
 * of three (see game.test.ts), but the rules of a sheet do not depend on its size.
 */
function makeScoring(): Scoring {
  return new Scoring(SCENARIOS, RULES);
}

describe("Scoring: first decision in a scenario", () => {
  it("safe gives the digit, 100 XP and the scenario badge", () => {
    const scoring = makeScoring();
    const result = scoring.applyOutcome("phishing", "safe");
    expect(result).toMatchObject({
      attempt: 1,
      xpAwarded: 100,
      digitAwarded: 4,
      badgeAwarded: "Phish Finder",
      breach: false,
      timePenalty: 0,
    });
    expect(scoring.xp).toBe(100);
    expect(scoring.scenarioBadges).toEqual(["Phish Finder"]);
  });

  it("partly safe gives the digit and 50 XP but no badge", () => {
    const scoring = makeScoring();
    const result = scoring.applyOutcome("phishing", "partly");
    expect(result).toMatchObject({ xpAwarded: 50, digitAwarded: 4, badgeAwarded: null });
    expect(scoring.scenarioBadges).toEqual([]);
  });

  it("unsafe gives nothing, adds a breach and costs 60 s", () => {
    const scoring = makeScoring();
    const result = scoring.applyOutcome("phishing", "unsafe");
    expect(result).toMatchObject({
      xpAwarded: 0,
      digitAwarded: null,
      badgeAwarded: null,
      breach: true,
      breachCount: 1,
      timePenalty: 60,
      gameOver: false,
    });
    expect(scoring.xp).toBe(0);
    expect(scoring.isComplete("phishing")).toBe(false);
  });
});

describe("Scoring: retry after an unsafe choice", () => {
  it("safe on retry gives the digit and 50 XP, but no badge", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "unsafe");
    const result = scoring.applyOutcome("phishing", "safe");
    expect(result).toMatchObject({
      attempt: 2,
      xpAwarded: 50,
      digitAwarded: 4,
      badgeAwarded: null,
    });
    expect(scoring.scenarioBadges).toEqual([]);
  });

  it("partly safe on retry gives the digit and 25 XP", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "unsafe");
    const result = scoring.applyOutcome("phishing", "partly");
    expect(result).toMatchObject({ xpAwarded: 25, digitAwarded: 4, badgeAwarded: null });
  });

  it("a second unsafe choice is another breach and another 60 s", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "unsafe");
    const result = scoring.applyOutcome("phishing", "unsafe");
    expect(result).toMatchObject({ attempt: 2, breachCount: 2, timePenalty: 60 });
  });

  it("the retry rule is per scenario: a breach in one does not reduce XP in the next", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "unsafe");
    scoring.applyOutcome("phishing", "safe");
    const result = scoring.applyOutcome("smishing", "safe");
    expect(result).toMatchObject({ xpAwarded: 100, badgeAwarded: "Scam Blocker" });
  });

  it("refuses a decision in a scenario that is already complete", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "safe");
    expect(() => scoring.applyOutcome("phishing", "safe")).toThrow();
  });
});

describe("Scoring: totals", () => {
  it("six safe first tries give the maximum 600 XP and all six badges", () => {
    const scoring = makeScoring();
    IDS.forEach((id) => scoring.applyOutcome(id, "safe"));
    expect(scoring.xp).toBe(600);
    expect(scoring.scenarioBadges).toHaveLength(6);
    expect(scoring.isPerfectReporter).toBe(true);
  });

  it("releases the digits in play order: 4 9 3 (Day 1), 7 1 6 (Day 2)", () => {
    const scoring = makeScoring();
    expect(scoring.digits).toEqual([null, null, null, null, null, null]);
    scoring.applyOutcome("phishing", "safe");
    scoring.applyOutcome("smishing", "partly");
    expect(scoring.digits).toEqual([4, null, null, 7, null, null]);
    IDS.filter((id) => id !== "phishing" && id !== "smishing").forEach((id) =>
      scoring.applyOutcome(id, "safe"),
    );
    expect(scoring.digits).toEqual([4, 9, 3, 7, 1, 6]);
    expect(scoring.exitCode).toBe("493716");
    expect(scoring.allDigitsEarned).toBe(true);
  });

  it("lists the scenarios that were breached", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "safe");
    scoring.applyOutcome("smishing", "unsafe");
    scoring.applyOutcome("smishing", "safe");
    expect(scoring.breachedScenarios).toEqual(["smishing"]);
  });
});

describe("Scoring: Breach Meter", () => {
  it("the second breach fills the Breach Meter (2 slots per day)", () => {
    const scoring = makeScoring();
    expect(scoring.applyOutcome("phishing", "unsafe").gameOver).toBe(false);
    const second = scoring.applyOutcome("phishing", "unsafe");
    expect(second.gameOver).toBe(true);
    expect(second.breachCount).toBe(2);
    expect(scoring.isBreachedOut).toBe(true);
  });
});

describe("Scoring: Reporter badge needs a safe FIRST try everywhere", () => {
  it("is lost by a partly safe result", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "partly");
    IDS.slice(1).forEach((id) => scoring.applyOutcome(id, "safe"));
    expect(scoring.isPerfectReporter).toBe(false);
  });

  it("is lost by an unsafe choice even if the retry is safe", () => {
    const scoring = makeScoring();
    scoring.applyOutcome("phishing", "unsafe");
    IDS.forEach((id) => scoring.applyOutcome(id, "safe"));
    expect(scoring.isPerfectReporter).toBe(false);
  });
});

describe("Scoring: red flags and hints", () => {
  it("records a found red flag once", () => {
    const scoring = makeScoring();
    expect(scoring.revealFlag("phishing", "phishing-sender")).toBe(true);
    expect(scoring.revealFlag("phishing", "phishing-sender")).toBe(false);
    expect(scoring.flagsFound("phishing")).toEqual(["phishing-sender"]);
  });

  it("ignores a flag that does not belong to the scenario", () => {
    const scoring = makeScoring();
    expect(scoring.revealFlag("phishing", "smishing-pay")).toBe(false);
  });

  it("a hint costs 30 s and highlights the first flag not yet found", () => {
    const scoring = makeScoring();
    scoring.revealFlag("phishing", "phishing-sender");
    const hint = scoring.useHint("phishing");
    expect(hint).toEqual({
      scenarioId: "phishing",
      flagId: "phishing-greeting",
      hintsLeft: 1,
      timePenalty: 30,
    });
  });

  it("each hint shows a different flag", () => {
    const scoring = makeScoring();
    const first = scoring.useHint("phishing");
    const second = scoring.useHint("phishing");
    expect(first?.flagId).toBe("phishing-sender");
    expect(second?.flagId).toBe("phishing-greeting");
  });

  it("allows only 2 hints per sheet (per day)", () => {
    const scoring = makeScoring();
    scoring.useHint("phishing");
    scoring.useHint("baiting");
    expect(scoring.hintsLeft).toBe(0);
    expect(scoring.useHint("baiting")).toBeNull();
  });

  it("does not spend a hint when every flag is already known", () => {
    const scoring = makeScoring();
    const baiting = SCENARIOS.find((scenario) => scenario.id === "baiting");
    baiting?.redFlags.forEach((flag) => scoring.revealFlag("baiting", flag.id));
    expect(scoring.useHint("baiting")).toBeNull();
    expect(scoring.hintsLeft).toBe(2);
  });
});

describe("determineEnding", () => {
  const base = { allDigitsEarned: true, breaches: 0, timeLeft: 300, maxBreaches: 3 };

  it("Clean Escape: all 6 digits and 0 breaches", () => {
    expect(determineEnding(base)).toBe("clean");
  });

  it("Escaped: all 6 digits and 1 or 2 breaches", () => {
    expect(determineEnding({ ...base, breaches: 1 })).toBe("escaped");
    expect(determineEnding({ ...base, breaches: 2 })).toBe("escaped");
  });

  it("Lockdown Failed: 3rd breach", () => {
    expect(determineEnding({ ...base, breaches: 3 })).toBe("failed");
    expect(determineEnding({ ...base, breaches: 3, allDigitsEarned: false })).toBe("failed");
  });

  it("Lockdown Failed: timer at 00:00", () => {
    expect(determineEnding({ ...base, timeLeft: 0 })).toBe("failed");
    expect(determineEnding({ ...base, timeLeft: 0, allDigitsEarned: false })).toBe("failed");
  });

  it("is undecided while digits are missing and the game is still alive", () => {
    expect(determineEnding({ ...base, allDigitsEarned: false })).toBeNull();
    expect(determineEnding({ ...base, allDigitsEarned: false, breaches: 2 })).toBeNull();
  });
});

describe("bonusBadges", () => {
  const perfect = { ending: "clean" as const, breaches: 0, timeLeft: 600, perfectReporter: true };

  it("gives all three for a fast, clean, all-safe escape", () => {
    expect(bonusBadges(perfect, RULES)).toEqual([
      BONUS_BADGES.cleanEscape,
      BONUS_BADGES.speedEscaper,
      BONUS_BADGES.reporter,
    ]);
  });

  it("Speed Escaper needs MORE than 4:00 left", () => {
    expect(bonusBadges({ ...perfect, timeLeft: 240 }, RULES)).not.toContain(
      BONUS_BADGES.speedEscaper,
    );
    expect(bonusBadges({ ...perfect, timeLeft: 240.5 }, RULES)).toContain(
      BONUS_BADGES.speedEscaper,
    );
  });

  it("Clean Escape needs 0 breaches", () => {
    const badges = bonusBadges(
      { ending: "escaped", breaches: 1, timeLeft: 600, perfectReporter: false },
      RULES,
    );
    expect(badges).toEqual([BONUS_BADGES.speedEscaper]);
  });

  it("gives nothing for a failed or abandoned game", () => {
    expect(bonusBadges({ ...perfect, ending: "failed" }, RULES)).toEqual([]);
    expect(bonusBadges({ ...perfect, ending: "quit" }, RULES)).toEqual([]);
  });
});
