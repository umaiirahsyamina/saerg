import { describe, expect, it } from "vitest";

import type { Outcome } from "../src/core/types";
import voiceJson from "../src/data/voice.json";
import { listPaths, validateScenario } from "../src/scenarios/tree";
import { scenarioDef, SCENARIO_DEFS, startScenario } from "./scenarioFakes";

const VOICE_IDS = new Set(Object.keys(voiceJson.lines));

/**
 * The outcome the specification gives for every finishing option
 * (CLAUDE.md Sections 8.2 – 8.7). This table is the "answer key" for the tests.
 */
const EXPECTED: Record<string, Record<string, Outcome>> = {
  phishing: {
    delete: "partly",
    report: "safe",
    "portal-close": "partly",
    "portal-login": "unsafe",
  },
  smishing: {
    "block-early": "safe",
    ignore: "partly",
    pay: "unsafe",
    "block-late": "safe",
    stop: "partly",
  },
  vishing: {
    "decline-twice": "partly",
    "hangup-1": "partly",
    "hangup-2": "partly",
    "hangup-3": "partly",
    "refuse-details": "partly",
    "read-tac": "unsafe",
    "refuse-tac": "partly",
    "call-997": "safe",
  },
  baiting: {
    "put-back": "partly",
    plug: "unsafe",
    "report-device": "safe",
  },
  tailgating: {
    hold: "unsafe",
    walk: "partly",
    "hold-2": "unsafe",
    "walk-2": "partly",
    "call-security": "safe",
  },
  shoulderSurfing: {
    "step-back": "safe",
    "type-anyway": "unsafe",
    cover: "partly",
  },
};

const PLAYABLE = Object.keys(EXPECTED);

describe("scenarios.json: decision trees", () => {
  for (const id of PLAYABLE) {
    describe(id, () => {
      const scenario = scenarioDef(id);

      it("has no mistakes (missing nodes, voice lines, consequences, dead ends)", () => {
        expect(validateScenario(scenario, VOICE_IDS)).toEqual([]);
      });

      it("gives every finishing option the outcome from the specification", () => {
        const finishing = Object.values(scenario.nodes ?? {})
          .flatMap((node) => node.options)
          .filter((option) => option.outcome);
        const actual = Object.fromEntries(finishing.map((option) => [option.id, option.outcome]));
        expect(actual).toEqual(EXPECTED[id]);
      });

      it("offers at least one safe, one partly safe and one unsafe ending", () => {
        const outcomes = new Set(listPaths(scenario).map((path) => path.outcome));
        expect(outcomes).toEqual(new Set(["safe", "partly", "unsafe"]));
      });

      it("anchors every red flag to an element of the overlay", () => {
        for (const flag of scenario.redFlags) {
          expect([flag.anchor].flat().filter(Boolean).length, flag.id).toBeGreaterThan(0);
        }
      });

      it("does not always list the safe option last", () => {
        // Only steps with a real choice count: a step with one option has no "position".
        const nodes = Object.values(scenario.nodes ?? {}).filter(
          (node) =>
            node.options.length > 1 && node.options.some((option) => option.outcome === "safe"),
        );
        if (nodes.length === 0) {
          return;
        }
        const safeIsLast = nodes.map(
          (node) => node.options[node.options.length - 1].outcome === "safe",
        );
        expect(safeIsLast.every(Boolean)).toBe(false);
      });
    });
  }

  it("catches a broken tree", () => {
    const broken = structuredClone(scenarioDef("phishing"));
    broken.nodes!.email.options[2].next = "nowhere";
    broken.nodes!.portal.options[1].consequenceId = "missing";
    const problems = validateScenario(broken, VOICE_IDS);
    expect(problems.some((problem) => problem.includes('missing node "nowhere"'))).toBe(true);
    expect(problems.some((problem) => problem.includes("consequenceId"))).toBe(true);
    expect(problems.some((problem) => problem.includes("never be reached"))).toBe(true);
  });

  it("gives all six scenarios a decision tree", () => {
    const withTrees = SCENARIO_DEFS.filter((scenario) => scenario.nodes).map((s) => s.id);
    expect([...withTrees].sort()).toEqual([...PLAYABLE].sort());
    expect(PLAYABLE).toHaveLength(6);
  });

  it("puts three scenarios on each day, numbered 1 to 3", () => {
    const byDay = (day: number): string[] =>
      SCENARIO_DEFS.filter((scenario) => scenario.day === day)
        .sort((a, b) => a.order - b.order)
        .map((scenario) => scenario.id);
    expect(byDay(1)).toEqual(["phishing", "baiting", "tailgating"]);
    expect(byDay(2)).toEqual(["smishing", "vishing", "shoulderSurfing"]);
    for (const scenario of SCENARIO_DEFS) {
      expect([1, 2, 3]).toContain(scenario.order);
    }
  });
});

describe("ScenarioRunner: every path of every scenario", () => {
  for (const id of PLAYABLE) {
    const scenario = scenarioDef(id);
    for (const path of listPaths(scenario)) {
      const name = `${id}: ${path.optionIds.join(" → ")} = ${path.outcome}`;

      it(name, async () => {
        const play = await startScenario(id);
        const index = play.game.scenarioIndex;
        for (const optionId of path.optionIds) {
          await play.choose(optionId);
        }

        expect(play.debriefs).toHaveLength(1);
        const { result } = play.debriefs[0];
        expect(result.outcome).toBe(path.outcome);
        expect(result.attempt).toBe(1);

        if (path.outcome === "unsafe") {
          // Consequence shown, breach counted, 60 s lost, and back at the same choice.
          expect(play.consequences).toHaveLength(1);
          expect(result).toMatchObject({ breach: true, breachCount: 1, timePenalty: 60 });
          expect(result.digitAwarded).toBeNull();
          expect(play.game.scoring.xp).toBe(0);
          expect(play.game.timer.timeLeft).toBe(540);
          expect(play.game.scenarioIndex).toBe(index);
          expect(play.game.phase).toBe("INTERACT");
          expect(play.offeredIds()).toContain(path.finalOption.id);
        } else {
          // Digit released, XP by the rules, and the next scenario is active.
          expect(play.consequences).toHaveLength(0);
          expect(result.digitAwarded).toBe(scenario.digit);
          expect(result.xpAwarded).toBe(path.outcome === "safe" ? 100 : 50);
          expect(result.badgeAwarded).toBe(path.outcome === "safe" ? scenario.badge : null);
          expect(play.overlayOpen()).toBe(false);
          expect(play.overlay().disposed).toBe(true);
          expect(play.worldTargets()).toEqual([]);
          expect(play.events.at(-1)).toEqual({
            type: "finished",
            scenarioId: id,
            outcome: path.outcome,
          });
          if (id === "tailgating" || id === "shoulderSurfing") {
            // The last scenario of each day leads to the code keypad instead of a clue.
            expect(play.game.scenarioIndex).toBe(index);
            expect(play.game.phase).toBe("EXIT_CODE");
            expect(play.clues).toHaveLength(0);
          } else {
            expect(play.game.scenarioIndex).toBe(index + 1);
            expect(play.game.phase).toBe("EXPLORE");
            expect(play.clues).toHaveLength(1);
          }
        }
      });
    }
  }
});

describe("ScenarioRunner: retry after an unsafe choice", () => {
  it("phishing: logging in, then closing the page gives the digit and 25 XP", async () => {
    const play = await startScenario("phishing");
    await play.choose("click");
    await play.choose("portal-login");
    // Back at the portal, the last decision point.
    expect(play.overlay().views.at(-1)).toBe("portal");
    await play.choose("portal-close");
    expect(play.debriefs[1].result).toMatchObject({
      attempt: 2,
      outcome: "partly",
      xpAwarded: 25,
      digitAwarded: 4,
    });
    expect(play.debriefs[1].tip).toMatch(/report it so IT can warn others/);
  });

  it("smishing: paying, then blocking gives the digit and 50 XP but no badge", async () => {
    const play = await startScenario("smishing");
    await play.choose("reply");
    await play.choose("done1");
    await play.choose("done2");
    const messagesBefore = play.overlay().messages.length;
    await play.choose("pay");
    expect(play.consequences[0].message).toBe("You've lost RM1,400.");
    // The chat is not replayed for the retry.
    expect(play.overlay().messages).toHaveLength(messagesBefore);
    await play.choose("block-late");
    expect(play.debriefs[1].result).toMatchObject({
      attempt: 2,
      xpAwarded: 50,
      badgeAwarded: null,
      digitAwarded: 7,
    });
  });

  it("vishing: reading the TAC returns to the TAC choice without replaying the call", async () => {
    const play = await startScenario("vishing");
    for (const optionId of ["answer", "protest", "cooperate", "give-ic", "read-tac"]) {
      await play.choose(optionId);
    }
    const playedBefore = play.played.length;
    expect(play.overlay().optionIds).toEqual(["report-4", "read-tac", "refuse-tac"]);
    expect(play.played).toHaveLength(playedBefore);
    await play.choose("report-4");
    await play.choose("call-997");
    expect(play.debriefs[1].result).toMatchObject({ outcome: "safe", xpAwarded: 50 });
  });

  it("the second unsafe choice ends the day and closes the overlay", async () => {
    const play = await startScenario("phishing");
    await play.choose("click");
    await play.choose("portal-login");
    await play.choose("portal-login");
    expect(play.game.state).toBe("FAILED");
    expect(play.overlayOpen()).toBe(false);
    expect(play.overlay().disposed).toBe(true);
  });
});

describe("ScenarioRunner: phishing details", () => {
  it("binds every option to a control of the email client", async () => {
    const play = await startScenario("phishing");
    expect(play.overlay().options.map((option) => option.control)).toEqual([
      "email-delete",
      "email-report",
      "email-cta",
    ]);
  });

  it("the clue is an IT reply after reporting, and a broadcast otherwise", async () => {
    const reported = await startScenario("phishing");
    await reported.choose("report");
    expect(reported.clues[0]).toEqual({
      speaker: "IT Helpdesk",
      text: "Thanks for reporting. Attackers may also leave things around the office tonight. As you look up, you notice something on the floor by the printer.",
    });

    const deleted = await startScenario("phishing");
    await deleted.choose("delete");
    expect(deleted.clues[0]).toEqual({
      speaker: "IT broadcast",
      text: "All staff: attackers may also leave things around the office tonight. As you look up, you notice something on the floor by the printer.",
    });
    expect(deleted.debriefs[0].tip).toBe("Deleting protects you. Reporting protects everyone.");
  });

  it("announces the report and each choice for analytics", async () => {
    const play = await startScenario("phishing");
    const reports: unknown[] = [];
    const choices: unknown[] = [];
    play.game.events.on("reported", (event) => reports.push(event));
    play.game.events.on("choiceMade", (event) => choices.push(event));
    await play.choose("report");
    expect(reports).toEqual([{ scenarioId: "phishing", channel: "it" }]);
    expect(choices).toEqual([
      expect.objectContaining({
        scenarioId: "phishing",
        nodeId: "email",
        optionId: "report",
        outcome: "safe",
        attempt: 1,
      }),
    ]);
  });
});

describe("ScenarioRunner: smishing details", () => {
  it("shows the player's replies and lets the scam messages arrive in order", async () => {
    const play = await startScenario("smishing");
    expect(play.overlay().messages).toEqual(["chat-offer"]);
    await play.choose("reply");
    await play.choose("done1");
    await play.choose("done2");
    expect(play.overlay().said).toEqual([
      "Interested",
      "Done. Screenshot sent.",
      "Done. Screenshot sent.",
    ]);
    expect(play.overlay().messages).toEqual([
      "chat-offer",
      "chat-task1",
      "chat-credit1",
      "chat-task2",
      "chat-credit2",
      "chat-vip",
      "chat-link",
      "chat-slots",
    ]);
  });
});

describe("ScenarioRunner: vishing details", () => {
  it("plays the lines of the full call in the order from the specification", async () => {
    const play = await startScenario("vishing");
    await play.choose("answer");
    expect(play.played).toEqual(["RAH_01", "RAH_02"]);
    await play.choose("ask-callback");
    expect(play.played.slice(2)).toEqual(["RAH_04", "RAH_05"]);
    await play.choose("cooperate");
    // RAH_06 hands over to the "bank officer"; with no reply for 8 s he pushes (BNK_05).
    expect(play.played.slice(4)).toEqual(["RAH_06", "BNK_01", "BNK_02", "BNK_03", "BNK_05"]);
    await play.choose("give-ic");
    expect(play.played.at(-1)).toBe("BNK_04");
    await play.choose("read-tac");
    expect(play.played.at(-1)).toBe("BNK_06");
  });

  it("the other first reply plays RAH_03 instead of RAH_04", async () => {
    const play = await startScenario("vishing");
    await play.choose("answer");
    await play.choose("protest");
    expect(play.played.slice(2)).toEqual(["RAH_03", "RAH_05"]);
  });

  it("declining once makes the phone ring again, and answering then starts with RAH_07", async () => {
    const play = await startScenario("vishing");
    await play.choose("decline");
    expect(play.overlay().views).toContain("missed");
    expect(play.overlay().optionIds).toEqual(["answer-late", "decline-twice"]);
    await play.choose("answer-late");
    expect(play.played).toEqual(["RAH_07", "RAH_01", "RAH_02"]);
    expect(play.overlay().optionIds).toEqual(["ask-callback", "protest", "hangup-1"]);
  });

  it("offers the 997 option only from the secrecy step onward", async () => {
    const play = await startScenario("vishing");
    const has997 = (): boolean => play.overlay().optionIds.some((id) => id.startsWith("report-"));
    expect(has997()).toBe(false); // ringing
    await play.choose("answer");
    expect(has997()).toBe(false); // node 1
    await play.choose("protest");
    expect(has997()).toBe(true); // node 2
    await play.choose("cooperate");
    expect(has997()).toBe(true); // node 3
    await play.choose("give-ic");
    expect(has997()).toBe(true); // node 4
  });

  it("the dialer can be cancelled, which returns to the call without replaying it", async () => {
    const play = await startScenario("vishing");
    await play.choose("answer");
    await play.choose("protest");
    await play.choose("report-2");
    expect(play.overlay().views.at(-1)).toBe("dialer");
    expect(play.overlay().options.map((option) => option.control)).toEqual([
      "dialer-call",
      "dialer-cancel",
    ]);
    const playedBefore = play.played.length;
    await play.choose("dialer-cancel");
    expect(play.overlay().optionIds).toEqual(["cooperate", "report-2", "hangup-2"]);
    expect(play.played).toHaveLength(playedBefore);
    expect(play.game.phase).toBe("INTERACT");
  });

  it("calling 997 is reported through the 997 channel", async () => {
    const play = await startScenario("vishing");
    const reports: unknown[] = [];
    play.game.events.on("reported", (event) => reports.push(event));
    await play.choose("answer");
    await play.choose("protest");
    await play.choose("report-2");
    await play.choose("call-997");
    expect(reports).toEqual([{ scenarioId: "vishing", channel: "997" }]);
  });

  it("does not let the player step away from a call", async () => {
    const play = await startScenario("vishing");
    expect(play.overlay().canLeave).toBe(false);
    await play.choose("answer");
    expect(play.overlay().canLeave).toBe(false);
  });
});

describe("ScenarioRunner: inspect mode, hints and stepping away", () => {
  it("counts a red flag only while inspect mode is on", async () => {
    const play = await startScenario("phishing");
    play.overlay().onFlagInspected("phishing-sender");
    expect(play.game.scoring.flagsFound("phishing")).toEqual([]);

    play.runner.toggleInspect();
    expect(play.overlay().inspectMode).toBe(true);
    play.overlay().onFlagInspected("phishing-sender");
    play.overlay().onFlagInspected("phishing-sender");
    expect(play.game.scoring.flagsFound("phishing")).toEqual(["phishing-sender"]);
    expect(play.overlay().marks).toEqual([{ flagId: "phishing-sender", mark: "found" }]);
  });

  it("the debrief says which flags were found and marks all of them in the overlay", async () => {
    const play = await startScenario("phishing");
    play.runner.toggleInspect();
    play.overlay().onFlagInspected("phishing-link");
    await play.choose("click");
    await play.choose("portal-login");
    const flags = play.debriefs[0].flags;
    expect(flags.map((flag) => flag.id)).toEqual(
      scenarioDef("phishing").redFlags.map((flag) => flag.id),
    );
    expect(flags.filter((flag) => flag.found).map((flag) => flag.id)).toEqual(["phishing-link"]);
  });

  it("a hint is pointed out in the overlay", async () => {
    const play = await startScenario("phishing");
    const hint = play.game.useHint();
    play.runner.showHint(hint!.flagId);
    expect(play.overlay().marks).toEqual([{ flagId: "phishing-sender", mark: "hint" }]);
  });

  it("stepping away keeps the place, and coming back does not restart the scenario", async () => {
    const play = await startScenario("smishing");
    await play.choose("reply");
    await play.choose("done1");
    const overlay = play.overlay();
    expect(overlay.canLeave).toBe(true);

    overlay.onLeave();
    expect(play.game.phase).toBe("EXPLORE");
    expect(play.overlayOpen()).toBe(false);
    expect(overlay.disposed).toBe(false);

    play.runner.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(play.overlay()).toBe(overlay); // the same chat, not a new one
    expect(overlay.optionIds).toEqual(["done2"]);
    expect(overlay.messages).toEqual(["chat-offer", "chat-task1", "chat-credit1", "chat-task2"]);
  });

  it("reset closes everything", async () => {
    const play = await startScenario("phishing");
    play.runner.reset();
    expect(play.overlay().disposed).toBe(true);
    expect(play.overlayOpen()).toBe(false);
    expect(play.runner.isOpen).toBe(false);
  });
});

describe("ScenarioRunner: baiting (carrying the USB drive)", () => {
  it("picking it up turns the scenario into a walk in the office with three targets", async () => {
    const play = await startScenario("baiting");
    expect(play.overlayOpen()).toBe(true); // the close-up of the label
    expect(play.runner.isRoaming).toBe(false);
    await play.choose("take");
    expect(play.overlayOpen()).toBe(false);
    expect(play.overlay().visible).toBe(false);
    expect(play.runner.isRoaming).toBe(true);
    expect(play.game.phase).toBe("INTERACT"); // the timer keeps running
    expect(play.worldTargets().map((target) => target.objectId)).toEqual([
      "itDropBox",
      "usbSpot",
      "laptop",
    ]);
    expect(play.instruction()).toMatch(/carrying the USB drive/);
    expect(play.events.map((event) => event.type)).toEqual(["node", "option", "node"]);
  });

  it("the drop box asks for confirmation, and declining keeps the drive in hand", async () => {
    const play = await startScenario("baiting");
    await play.choose("take");
    await play.choose("to-dropbox");
    expect(play.overlayOpen()).toBe(true);
    expect(play.overlay().views.at(-1)).toBe("dropbox");
    expect(play.overlay().optionIds).toEqual(["report-device", "dropbox-cancel"]);
    await play.choose("dropbox-cancel");
    expect(play.runner.isRoaming).toBe(true);
    expect(play.worldTargets()).toHaveLength(3);
  });

  it("reporting at the drop box is safe and reported to IT", async () => {
    const play = await startScenario("baiting");
    const reports: unknown[] = [];
    play.game.events.on("reported", (event) => reports.push(event));
    await play.choose("take");
    await play.choose("to-dropbox");
    await play.choose("report-device");
    expect(reports).toEqual([{ scenarioId: "baiting", channel: "it" }]);
    expect(play.debriefs[0].result).toMatchObject({ outcome: "safe", digitAwarded: 9 });
  });

  it("plugging it in shows the ransomware, then the player is carrying it again", async () => {
    const play = await startScenario("baiting");
    await play.choose("take");
    await play.choose("plug");
    expect(play.consequences[0].title).toBe("Bonus_2026.xlsx.exe");
    expect(play.events).toContainEqual({
      type: "consequence",
      scenarioId: "baiting",
      consequenceId: "ransomware",
    });
    expect(play.runner.isRoaming).toBe(true);
    expect(play.overlayOpen()).toBe(false);
    await play.choose("put-back");
    expect(play.debriefs[1].result).toMatchObject({ attempt: 2, outcome: "partly", xpAwarded: 25 });
    expect(play.debriefs[1].tip).toBe("The next person might plug it in. Hand it to IT.");
  });

  it("starting again while carrying does nothing", async () => {
    const play = await startScenario("baiting");
    await play.choose("take");
    const eventsBefore = play.events.length;
    play.runner.start();
    expect(play.events).toHaveLength(eventsBefore);
    expect(play.runner.isRoaming).toBe(true);
  });

  it("reset while carrying clears the targets and tells the 3D hooks", async () => {
    const play = await startScenario("baiting");
    await play.choose("take");
    play.runner.reset();
    expect(play.worldTargets()).toEqual([]);
    expect(play.runner.isRoaming).toBe(false);
    expect(play.events.at(-1)).toEqual({ type: "aborted", scenarioId: "baiting" });
  });
});

describe("ScenarioRunner: tailgating (the courier)", () => {
  it("the courier speaks COU_01 and COU_02, then four options appear in the specified order", async () => {
    const play = await startScenario("tailgating");
    expect(play.played).toEqual(["COU_01", "COU_02"]);
    expect(play.overlay().optionIds).toEqual(["ask-pass", "refuse", "hold", "walk"]);
  });

  it("asking for a pass plays COU_03 and removes that option; hesitating plays COU_04", async () => {
    const play = await startScenario("tailgating");
    await play.choose("ask-pass");
    expect(play.overlay().optionIds).toEqual(["refuse-2", "hold-2", "walk-2"]);
    // In the tests the 8 seconds pass at once, so the idle line has already played.
    expect(play.played.slice(2)).toEqual(["COU_03", "COU_04"]);
  });

  it("refusing plays COU_05 and sends the player to the wall phone", async () => {
    const play = await startScenario("tailgating");
    const reports: unknown[] = [];
    play.game.events.on("reported", (event) => reports.push(event));
    await play.choose("refuse");
    expect(play.played.at(-1)).toBe("COU_05");
    expect(play.runner.isRoaming).toBe(true);
    expect(play.worldTargets().map((target) => target.objectId)).toEqual(["wallPhone"]);
    await play.choose("call-security");
    expect(reports).toEqual([{ scenarioId: "tailgating", channel: "security" }]);
    expect(play.debriefs[0].result.outcome).toBe("safe");
    // Tailgating is the last check of Day 1: no clue, the exit keypad is next.
    expect(play.clues).toHaveLength(0);
    expect(play.game.phase).toBe("EXIT_CODE");
  });

  it("holding the door plays COU_06 and the CCTV replay", async () => {
    const play = await startScenario("tailgating");
    await play.choose("hold");
    expect(play.played.at(-1)).toBe("COU_06");
    expect(play.consequences[0].beats.map((beat) => beat.action)).toContain("cctvReplay");
  });

  it("walking through plays COU_07 and is partly safe with the alert-security tip", async () => {
    const play = await startScenario("tailgating");
    await play.choose("walk");
    expect(play.played.at(-1)).toBe("COU_07");
    expect(play.debriefs[0].tip).toMatch(/Alert security/);
  });
});

describe("ScenarioRunner: shoulder surfing (the finale)", () => {
  it("Daniel speaks DAN_01, the camera cuts, then DAN_02, and the password field unlocks", async () => {
    const play = await startScenario("shoulderSurfing");
    expect(play.played).toEqual(["DAN_01", "DAN_02"]);
    expect(play.overlay().views).toContain("cut");
    expect(play.overlay().options.map((option) => option.control)).toEqual(["password-focus"]);
    const nodes = play.events.filter((event) => event.type === "node").map((e) => e.nodeId);
    expect(nodes).toEqual(["arrive", "cut", "login"]);
  });

  it("focusing the password field plays DAN_03 and offers the three options in order", async () => {
    const play = await startScenario("shoulderSurfing");
    await play.choose("focus-password");
    expect(play.played.at(-1)).toBe("DAN_03");
    expect(play.overlay().optionIds).toEqual(["step-back", "type-anyway", "cover"]);
  });

  it("each option plays its own reply from Daniel", async () => {
    for (const [optionId, voiceId] of [
      ["step-back", "DAN_04"],
      ["cover", "DAN_05"],
      ["type-anyway", "DAN_06"],
    ]) {
      const play = await startScenario("shoulderSurfing");
      await play.choose("focus-password");
      await play.choose(optionId);
      expect(play.played.at(-1), optionId).toBe(voiceId);
    }
  });

  it("after a safe finale the game waits for the exit code", async () => {
    const play = await startScenario("shoulderSurfing");
    await play.choose("focus-password");
    await play.choose("step-back");
    expect(play.game.phase).toBe("EXIT_CODE");
    expect(play.game.scoring.allDigitsEarned).toBe(true);
    expect(play.game.submitExitCode("716")).toBe(true);
    expect(play.game.state).toBe("EXIT_SEQUENCE");
  });
});
