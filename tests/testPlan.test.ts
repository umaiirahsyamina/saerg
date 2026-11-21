/**
 * testPlan.test.ts — writes docs/TEST_PLAN.md (CLAUDE.md Section 12, "Final test").
 *
 * For every scenario it lists every route through the decision tree (safe,
 * partly safe, unsafe) and every retry after an unsafe choice. Each route is
 * PLAYED through the real ScenarioRunner here, and the result is checked
 * against the rules in Section 6 before it is written into the table. So the
 * document can never disagree with the game.
 *
 * Each row ends with a link that plays the same route in the browser through
 * the debug panel. To regenerate the document after changing scenarios.json:
 *
 *     npm run test-plan
 */
import { describe, expect, it } from "vitest";

import { RULES } from "../src/core/rules";
import type { Outcome } from "../src/core/types";
import { listPaths, listPathsFrom, type ScenarioPath } from "../src/scenarios/tree";
import type { ScenarioDef } from "../src/scenarios/types";
import { SCENARIO_DEFS, startScenario } from "./scenarioFakes";

/** Address of the game while `npm run dev` is running. */
const DEV_URL = "http://localhost:5173/";

/** One row of the plan. */
interface Row {
  label: string;
  outcome: Outcome;
  retryOutcome?: Outcome;
  digit: number | null;
  xp: number;
  breaches: number;
  events: string[];
  /** Debug-panel commands that play this route. */
  commands: string[];
  /** What the game shows afterwards. */
  then: string;
}

/** The option labels along a path, for people to read. */
function describePath(scenario: ScenarioDef, path: ScenarioPath): string {
  const options = Object.values(scenario.nodes ?? {}).flatMap((node) => node.options);
  return path.optionIds
    .map((id) => options.find((option) => option.id === id)?.label ?? id)
    .join(" → ");
}

/** Plays a route (and optionally a retry) through the ScenarioRunner and records what happened. */
async function play(scenario: ScenarioDef, path: ScenarioPath, retry?: ScenarioPath) {
  const harness = await startScenario(scenario.id);
  const events = ["scenario_start"];
  harness.game.events.on("choiceMade", (event) =>
    events.push(
      `choice_made(${event.nodeId}/${event.optionId}${event.outcome ? ", " + event.outcome : ""}` +
        `${event.attempt > 1 ? ", attempt " + event.attempt : ""})`,
    ),
  );
  harness.game.events.on("reported", (event) => events.push(`reported(${event.channel})`));
  harness.game.events.on("outcome", (result) => {
    if (result.breach) events.push(`breach(${result.breachCount})`);
  });

  for (const optionId of [...path.optionIds, ...(retry?.optionIds ?? [])]) {
    await harness.choose(optionId);
  }
  const final = harness.debriefs[harness.debriefs.length - 1].result;
  return {
    events,
    digit: final.digitAwarded,
    xp: harness.game.scoring.xp,
    breaches: harness.game.scoring.breaches,
    phase: harness.game.phase,
    scenarioIndex: harness.game.scenarioIndex,
  };
}

/** Debug-panel commands that play the same route in the browser. */
function commandsFor(scenario: ScenarioDef, path: ScenarioPath, retry?: ScenarioPath): string[] {
  const commands = ["consent:TEST01", `scenario:${scenario.order}`, "interact"];
  commands.push(...path.optionIds.map((id) => `option:${id}`));
  if (path.outcome === "unsafe") {
    commands.push("click:.consequence .menu-button", "click:.debrief .menu-button");
  }
  if (retry) {
    commands.push(...retry.optionIds.map((id) => `option:${id}`));
  }
  if (path.outcome !== "unsafe" || retry) {
    commands.push("click:.debrief .menu-button");
  }
  commands.push("snapshot");
  return commands;
}

/** The XP Section 6 gives for an outcome, on the first try or on a retry. */
function expectedXp(outcome: Outcome, isRetry: boolean): number {
  if (outcome === "unsafe") return 0;
  if (isRetry) return outcome === "safe" ? RULES.xp.retrySafe : RULES.xp.retryPartly;
  return outcome === "safe" ? RULES.xp.safe : RULES.xp.partly;
}

/** What the game should show after a route that released the digit. */
function thenAfterDigit(scenario: ScenarioDef): string {
  return scenario.order === SCENARIO_DEFS.length
    ? "Exit keypad opens"
    : `Clue; objective ${scenario.order + 1} / ${SCENARIO_DEFS.length}`;
}

/** Builds and checks every row of one scenario. */
async function rowsFor(scenario: ScenarioDef): Promise<Row[]> {
  const rows: Row[] = [];
  for (const path of listPaths(scenario)) {
    // ---- the route on its own (first try)
    const first = await play(scenario, path);
    const isUnsafe = path.outcome === "unsafe";
    expect(first.xp, describePath(scenario, path)).toBe(expectedXp(path.outcome, false));
    expect(first.breaches).toBe(isUnsafe ? 1 : 0);
    expect(first.digit).toBe(isUnsafe ? null : scenario.digit);
    if (isUnsafe) {
      expect(first.phase).toBe("INTERACT");
      expect(first.scenarioIndex).toBe(scenario.order - 1);
    }
    rows.push({
      label: describePath(scenario, path),
      outcome: path.outcome,
      digit: first.digit,
      xp: first.xp,
      breaches: first.breaches,
      events: first.events,
      commands: commandsFor(scenario, path),
      then: isUnsafe ? "Consequence, debrief, back to the same choice" : thenAfterDigit(scenario),
    });

    // ---- every retry from the point where the unsafe choice was made
    if (isUnsafe) {
      const retryNode = path.nodeIds[path.nodeIds.length - 1];
      const retries = listPathsFrom(scenario, retryNode).filter(
        (retry) => retry.outcome !== "unsafe",
      );
      for (const retry of retries) {
        const result = await play(scenario, path, retry);
        expect(result.xp, `retry ${retry.optionIds.join(",")}`).toBe(
          expectedXp(retry.outcome, true),
        );
        expect(result.breaches).toBe(1);
        expect(result.digit).toBe(scenario.digit);
        rows.push({
          label: `${describePath(scenario, path)} ⟶ retry: ${describePath(scenario, retry)}`,
          outcome: "unsafe",
          retryOutcome: retry.outcome,
          digit: result.digit,
          xp: result.xp,
          breaches: result.breaches,
          events: result.events,
          commands: commandsFor(scenario, path, retry),
          then: `${thenAfterDigit(scenario)}; no badge`,
        });
      }
    }
  }
  return rows;
}

const OUTCOME_WORDS: Record<Outcome, string> = {
  safe: "Safe",
  partly: "Partly safe",
  unsafe: "Unsafe",
};

function markdownFor(sections: { scenario: ScenarioDef; rows: Row[] }[]): string {
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const lines: string[] = [
    "# SAERG test plan",
    "",
    "<!-- Generated by tests/testPlan.test.ts. Do not edit by hand: run `npm run test-plan`. -->",
    "",
    `Every route through every scenario: ${total} routes, including every retry after an unsafe choice.`,
    "",
    "**How this list is checked.** `npm test` plays each route through the real scenario engine and",
    "compares the digit, XP and Breach Meter with the rules in Section 6 of the specification. A",
    "route that disagrees fails the test, so this document always matches the game.",
    "",
    "**How to check a route in the browser.** Start `npm run dev`, then open the route's **Run** link.",
    "The debug panel plays the route automatically (20× faster, silent). At the end it records the",
    "game's state; the panel's readout and the HUD show the digit, XP and Breach Meter.",
    "Each link starts the scenario with the earlier digits already granted (0 XP for them), so the",
    "XP shown is for this scenario only.",
    "",
    "Legend: **XP** and **Breach** are the totals after the route. *Events logged* are the",
    "analytics events from Section 11 (every event also carries sessionId, participantCode, ts,",
    "isReplay).",
    "",
  ];

  for (const { scenario, rows } of sections) {
    lines.push(
      `## ${scenario.order}. ${scenario.title} (digit ${scenario.digit}, badge "${scenario.badge}")`,
      "",
      "| # | Choices | Result | Digit | XP | Breach | Then | Events logged | Run |",
      "| - | ------- | ------ | ----- | -- | ------ | ---- | ------------- | --- |",
    );
    rows.forEach((row, index) => {
      const result = row.retryOutcome
        ? `Unsafe, then ${OUTCOME_WORDS[row.retryOutcome].toLowerCase()}`
        : OUTCOME_WORDS[row.outcome];
      const link = `${DEV_URL}?debug=1&fast=1&do=${encodeURIComponent(row.commands.join(","))}`;
      lines.push(
        `| ${scenario.order}.${index + 1} | ${row.label} | ${result} | ${row.digit ?? "—"} | ${row.xp} | ` +
          `${row.breaches} | ${row.then} | ${row.events.join(" → ")} | [Run](${link}) |`,
      );
    });
    lines.push("");
  }

  lines.push(
    "## Rules that apply across scenarios",
    "",
    "| Check | How | Expected |",
    "| ----- | --- | -------- |",
    '| Badge only on a safe first try | Any "Safe" row above, then press Tab | The scenario\'s badge shows as earned; never after a retry |',
    "| Third breach ends the game | Debug panel: Start lockdown, then Unsafe three times | Breach Meter full, Lockdown Failed ending, AIN_06 voicemail |",
    "| Timer reaches 00:00 | Debug panel: Start lockdown, then 0:10 and wait | Lockdown Failed ending |",
    '| Timer warning | Debug panel: 3:05 and wait | At 3:00 a chime and "PA Three minutes remaining"; under 3:00 the timer is red and pulses |',
    "| Unsafe costs 60 s | Any Unsafe row | The timer drops by 60 s; it is stopped during the consequence and debrief |",
    "| Hints | Press H during a scenario, three times | Each costs 30 s and outlines a red flag not yet found; the button is greyed out at 0 |",
    '| Fixed order | During scenario 1, press E on the USB drive | "Not now. Finish your current check first." and the objective card flashes |',
    "| Idle nudge | Start the lockdown and do nothing for 60 s | The objective card pulses and the laptop glows until you act |",
    "| Clean Escape | Choose the safe option in every scenario, then enter 471936 | 600 XP, all 9 badges if finished with more than 8:00 left, AIN_04 |",
    "| Escaped | One unsafe choice, everything else safe, then enter 471936 | Escaped ending, the breached scenario listed, AIN_05 |",
    "| Wrong exit code | Enter 000000 on the keypad | The code field shakes; the keypad stays open |",
    "| Pause | Press Esc during the lockdown | Timer, speech and sounds stop; Resume continues |",
    '| Quit | Pause → Quit → Yes, quit | THANKS screen; `game_end` logged with ending "quit" |',
    "| Tab hidden | Switch to another tab during the lockdown | The pause menu is open on return; no time was lost |",
    "| Replay | THANKS → Play again | Intro, no consent or quizzes, USB drive back on the floor; `replay_start` logged |",
    "| Tab closed | Close the tab mid-game with the server running | Events up to then reach the server; the session's `session_complete` is false |",
    "| No WebGL | Open the game with hardware acceleration switched off in the browser settings | A message asking for a recent Chrome, Edge or Firefox |",
    "",
  );
  return lines.join("\n");
}

describe("docs/TEST_PLAN.md", () => {
  it("lists every route through every scenario, checked against the rules", async () => {
    const sections = [];
    for (const scenario of [...SCENARIO_DEFS].sort((a, b) => a.order - b.order)) {
      sections.push({ scenario, rows: await rowsFor(scenario) });
    }
    // Every scenario offers at least one safe, one partly safe and one unsafe route.
    for (const { rows } of sections) {
      expect(new Set(rows.map((row) => row.outcome))).toEqual(
        new Set(["safe", "partly", "unsafe"]),
      );
    }
    await expect(markdownFor(sections)).toMatchFileSnapshot("../docs/TEST_PLAN.md");
  }, 60_000);
});
