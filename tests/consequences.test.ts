/**
 * Milestone 10: animated consequences.
 *
 *  - every consequence in scenarios.json has 3–4 valid beats lasting 6–10 s in total,
 *  - every unsafe option leads to such a consequence,
 *  - the beat timeline and the Skip delay follow the rules,
 *  - GameClock.animate runs on game time, so the pause menu freezes the animation.
 *
 * That every unsafe path still reaches the debrief and the retry is checked for
 * every path in scenarios.test.ts ("every path of every scenario").
 */
import { describe, expect, it } from "vitest";

import scenariosJson from "../src/data/scenarios.json";
import {
  beatStarts,
  CONSEQUENCE_ACTIONS,
  consequenceProblems,
  MAX_TOTAL_MS,
  MIN_TOTAL_MS,
  SKIP_AFTER_MS,
  skipDelayMs,
  totalMs,
  type BeatDef,
} from "../src/scenarios/consequences/beats";
import { GameClock } from "../src/scenarios/GameClock";
import type { ConsequenceDef, ScenarioDef } from "../src/scenarios/types";

const SCENARIOS = scenariosJson.scenarios as unknown as ScenarioDef[];

/** Lets resolved promises run their "then" code. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const beat = (ms: number, action = "passwordFlies"): BeatDef => ({ action, caption: "x", ms });

describe("consequences in scenarios.json", () => {
  for (const scenario of SCENARIOS) {
    for (const [id, consequence] of Object.entries(scenario.consequences ?? {})) {
      describe(`${scenario.id}.${id}`, () => {
        it("has valid beats (known actions, captions, 3–4 beats, 6–10 s)", () => {
          expect(consequenceProblems(scenario.id, consequence)).toEqual([]);
        });

        it("lasts between 6 and 10 seconds", () => {
          const total = totalMs(consequence.beats);
          expect(total).toBeGreaterThanOrEqual(MIN_TOTAL_MS);
          expect(total).toBeLessThanOrEqual(MAX_TOTAL_MS);
        });

        it("only uses actions its scene knows", () => {
          const known = CONSEQUENCE_ACTIONS[scenario.id as keyof typeof CONSEQUENCE_ACTIONS];
          for (const { action } of consequence.beats) {
            expect(known).toContain(action);
          }
        });
      });
    }
  }

  it("gives every unsafe option a consequence with beats", () => {
    let unsafe = 0;
    for (const scenario of SCENARIOS) {
      for (const node of Object.values(scenario.nodes ?? {})) {
        for (const option of node.options) {
          if (option.outcome !== "unsafe") {
            continue;
          }
          unsafe += 1;
          const consequence = scenario.consequences?.[option.consequenceId ?? ""];
          expect(consequence, `${scenario.id}/${option.id}`).toBeDefined();
          expect(consequence?.beats.length).toBeGreaterThanOrEqual(3);
        }
      }
    }
    expect(unsafe).toBeGreaterThanOrEqual(6); // at least one per scenario
  });

  it("has a consequence for all six scenarios", () => {
    const withConsequence = SCENARIOS.filter(
      (scenario) => Object.keys(scenario.consequences ?? {}).length > 0,
    ).map((scenario) => scenario.id);
    expect(withConsequence.sort()).toEqual(Object.keys(CONSEQUENCE_ACTIONS).sort());
  });
});

describe("beat timeline", () => {
  it("adds up the beats and knows when each one starts", () => {
    const beats = [beat(2500), beat(3000), beat(2500)];
    expect(totalMs(beats)).toBe(8000);
    expect(beatStarts(beats)).toEqual([0, 2500, 5500]);
  });

  it("shows Skip after 2 s the first time, at once for a scene already seen", () => {
    expect(skipDelayMs(false)).toBe(SKIP_AFTER_MS);
    expect(SKIP_AFTER_MS).toBe(2000);
    expect(skipDelayMs(true)).toBe(0);
  });

  it("reports every kind of mistake", () => {
    const tooShort: ConsequenceDef = {
      title: "",
      message: "",
      beats: [beat(1000, "danceParty"), { action: "inboxSpread", caption: " ", ms: 0 }],
    };
    const problems = consequenceProblems("phishing", tooShort).join("\n");
    expect(problems).toContain("no title");
    expect(problems).toContain("no closing message");
    expect(problems).toContain("has 2 beats");
    expect(problems).toContain('unknown action "danceParty"');
    expect(problems).toContain("beat 2: has no caption");
    expect(problems).toContain("beat 2: needs a length");
    expect(problems).toContain("lasts 1000 ms");
  });

  it("rejects a scene that is too long", () => {
    const tooLong: ConsequenceDef = {
      title: "t",
      message: "m",
      beats: [beat(4000), beat(4000, "inboxSpread"), beat(4000, "accountTakenOver")],
    };
    expect(consequenceProblems("phishing", tooLong)).toEqual(["lasts 12000 ms (needs 6000–10000)"]);
  });
});

describe("GameClock.animate", () => {
  it("reports progress from 0 to 1 in game time, then resolves", async () => {
    const clock = new GameClock();
    const frames: number[] = [];
    let done = false;
    void clock.animate(1000, (t) => frames.push(t)).then(() => (done = true));
    clock.update(250);
    clock.update(250);
    await flush();
    expect(frames).toEqual([0, 0.25, 0.5]);
    expect(done).toBe(false);
    clock.update(600); // overshoots: progress stops at 1
    await flush();
    expect(frames.at(-1)).toBe(1);
    expect(done).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("freezes while the game is paused (the clock is not updated)", async () => {
    const clock = new GameClock();
    const frames: number[] = [];
    void clock.animate(1000, (t) => frames.push(t));
    clock.update(300);
    // Paused: main.ts stops calling update, so nothing moves however long it lasts.
    await flush();
    await flush();
    expect(frames).toEqual([0, 0.3]);
    expect(clock.pending).toBe(1);
    clock.update(700); // resumed
    await flush();
    expect(frames.at(-1)).toBe(1);
  });

  it("runs beside waits, and scale shortens both (fast debug mode)", async () => {
    const clock = new GameClock();
    clock.scale = 0.1;
    const order: string[] = [];
    void clock.wait(1000).then(() => order.push("wait"));
    void clock.animate(2000, () => undefined).then(() => order.push("animate"));
    clock.update(100);
    await flush();
    expect(order).toEqual(["wait"]);
    clock.update(100);
    await flush();
    expect(order).toEqual(["wait", "animate"]);
  });

  it("finishes at once for zero length", async () => {
    const clock = new GameClock();
    const frames: number[] = [];
    let done = false;
    void clock.animate(0, (t) => frames.push(t)).then(() => (done = true));
    await flush();
    expect(frames).toEqual([0, 1]);
    expect(done).toBe(true);
  });
});
