/**
 * runnerUi.ts — connects the ScenarioRunner to the real page.
 *
 * The runner only knows the `RunnerUi` interface. This file provides the real
 * implementation: it creates the right overlay for a scenario and opens the
 * consequence, debrief and clue using the UI modules.
 */
import text from "../data/text.json";
import { showConsequence } from "../ui/consequence";
import { rewardLines, showDebrief } from "../ui/debrief";
import { CallOverlay } from "./overlays/CallOverlay";
import { ChatOverlay } from "./overlays/ChatOverlay";
import { EmailOverlay } from "./overlays/EmailOverlay";
import type { RunnerUi, ScenarioDef, ScenarioOverlay } from "./types";

export interface RunnerUiOptions {
  /** Element the overlays and panels are added to. */
  overlayRoot: HTMLElement;
  setOverlayOpen: (open: boolean) => void;
  /** Show a message at the top of the screen for a number of seconds. */
  showNotice: (message: string, seconds?: number) => void;
  /** Time between red flags appearing in the debrief (shortened in fast debug mode). */
  debriefRevealMs: () => number;
}

/** How long a clue stays on screen. */
const CLUE_SECONDS = 8;

function createOverlay(parent: HTMLElement, scenario: ScenarioDef): ScenarioOverlay {
  switch (scenario.overlay) {
    case "email":
      return new EmailOverlay(parent, scenario);
    case "chat":
      return new ChatOverlay(parent, scenario);
    case "call":
      return new CallOverlay(parent, scenario);
    default:
      throw new Error(`Scenario "${scenario.id}" has no overlay`);
  }
}

export function createRunnerUi(options: RunnerUiOptions): RunnerUi {
  const { overlayRoot } = options;
  return {
    createOverlay: (scenario) => createOverlay(overlayRoot, scenario),
    setOverlayOpen: options.setOverlayOpen,

    showConsequence: (consequence, wait, onDone) =>
      showConsequence(overlayRoot, consequence, wait, onDone),

    showDebrief: (data, onReveal, onContinue) =>
      showDebrief(
        overlayRoot,
        {
          scenarioTitle: data.scenario.title,
          outcome: data.result.outcome,
          rewards: rewardLines(data.result),
          // A partly safe result always gets advice on why reporting matters.
          tip: data.tip ?? (data.result.outcome === "partly" ? text.debrief.defaultTip : undefined),
          redFlags: data.flags.map((flag) => ({ text: flag.text, found: flag.found })),
          lesson: data.scenario.debrief.lesson,
          card: data.scenario.debrief.card,
          buttonLabel: data.result.breach ? text.debrief.retry : text.common.continue,
          docked: true,
          revealMs: options.debriefRevealMs(),
        },
        onContinue,
        (index) => onReveal(data.flags[index].id),
      ),

    showClue: (speaker, clueText) =>
      options.showNotice(speaker ? `${speaker}: ${clueText}` : clueText, CLUE_SECONDS),
  };
}
