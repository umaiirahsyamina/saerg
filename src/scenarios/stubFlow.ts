/**
 * stubFlow.ts — TEMPORARY stand-in for the six scenarios (Milestone 3).
 *
 * The real ScenarioRunner (Milestone 4) plays each scenario's decision tree
 * from scenarios.json. Until then, pressing E on the current scenario's object
 * opens a plain three-way choice so the whole game flow can be tested:
 *
 *   choice panel → (unsafe: consequence message) → debrief → clue → next scenario
 *   after scenario 6: a stand-in for the exit keypad
 *
 * It uses the real game rules (Game), the real choice panel and the real
 * debrief. Only the scenario CONTENT is fake.
 */
import type { Game } from "../core/Game";
import type { Outcome, OutcomeResult } from "../core/types";
import text from "../data/text.json";
import { showChoices } from "../ui/choicePanel";
import { showDebrief } from "../ui/debrief";
import { fill } from "../ui/dom";
import { showMessage } from "../ui/messagePanel";

export interface StubFlowOptions {
  game: Game;
  /** Element that the panels are added to. */
  overlayRoot: HTMLElement;
  /** Tell the rest of the UI that a panel is open (frees the mouse, stops walking). */
  setOverlayOpen: (open: boolean) => void;
  /** Show a short message at the top of the screen. */
  showNotice: (message: string) => void;
}

export interface StubFlow {
  /** The player pressed E on the current scenario's object. */
  start(): void;
  /** Close any open panel (the game ended, or the debug panel changed things). */
  reset(): void;
  readonly isOpen: boolean;
}

export function createStubFlow(options: StubFlowOptions): StubFlow {
  const { game, overlayRoot } = options;
  /** Closes whichever panel is open now. */
  let closeCurrent: (() => void) | null = null;

  function open(closer: () => void): void {
    closeCurrent = closer;
    options.setOverlayOpen(true);
  }

  function finish(): void {
    closeCurrent?.();
    closeCurrent = null;
    options.setOverlayOpen(false);
  }

  /** The three-way decision for the current scenario. */
  function openChoices(): void {
    const scenario = game.currentScenario;
    open(
      showChoices(
        overlayRoot,
        {
          prompt: fill(text.stub.prompt, { title: scenario.title }),
          note: text.stub.note,
          // Deliberately not ordered safe-first: see "Choice order" in CLAUDE.md Section 7.
          options: [
            { id: "partly", label: text.stub.partly },
            { id: "unsafe", label: text.stub.unsafe },
            { id: "safe", label: text.stub.safe },
            { id: "leave", label: text.stub.leave },
          ],
        },
        (choice) => {
          if (choice === "leave") {
            game.cancelInteraction();
            finish();
            return;
          }
          decide(choice as Outcome);
        },
      ),
    );
  }

  function decide(outcome: Outcome): void {
    const scenario = game.currentScenario;
    const result = game.resolveOutcome(outcome);
    if (game.state !== "LOCKDOWN") {
      finish(); // the third breach or the time penalty ended the game
      return;
    }
    if (result.breach) {
      open(
        showMessage(
          overlayRoot,
          {
            title: `${text.stub.consequenceTitle} · ${scenario.title}`,
            body: text.stub.consequenceBody,
            className: "is-danger",
            buttonLabel: text.common.continue,
          },
          () => {
            game.finishConsequence();
            openDebrief(result);
          },
        ),
      );
    } else {
      openDebrief(result);
    }
  }

  function openDebrief(result: OutcomeResult): void {
    const scenario = game.currentScenario;
    const rewards: string[] = [];
    if (result.digitAwarded !== null) {
      rewards.push(fill(text.debrief.digit, { digit: result.digitAwarded }));
    }
    if (result.xpAwarded > 0) {
      rewards.push(fill(text.debrief.xp, { xp: result.xpAwarded }));
    }
    if (result.badgeAwarded) {
      rewards.push(fill(text.debrief.badge, { badge: result.badgeAwarded }));
    }
    if (result.breach) {
      rewards.push(fill(text.debrief.breach, { seconds: result.timePenalty }));
    }

    open(
      showDebrief(
        overlayRoot,
        {
          scenarioTitle: scenario.title,
          outcome: result.outcome,
          rewards,
          // Real tips are written per option in Milestone 4.
          tip: result.outcome === "partly" ? text.debrief.defaultTip : undefined,
          redFlags: scenario.redFlags.map((flag) => flag.text),
          lesson: scenario.debrief.lesson,
          card: scenario.debrief.card,
          buttonLabel: result.breach ? text.debrief.retry : text.common.continue,
        },
        afterDebrief,
      ),
    );
  }

  function afterDebrief(): void {
    game.finishDebrief();
    if (game.phase === "INTERACT") {
      openChoices(); // retry after an unsafe choice
    } else if (game.phase === "EXIT_CODE") {
      openExitCode();
    } else {
      // CLUE: the real clues (IT reply, phone buzz, ...) arrive with each scenario.
      options.showNotice(text.stub.clue);
      game.finishClue();
      finish();
    }
  }

  /** Stand-in for the exit keypad built in Milestone 5. */
  function openExitCode(): void {
    open(
      showChoices(
        overlayRoot,
        {
          prompt: text.stub.codePrompt,
          note: text.stub.note,
          options: [
            { id: "wrong", label: text.stub.codeWrong },
            { id: "correct", label: text.stub.codeCorrect },
          ],
        },
        (choice) => {
          const code = choice === "correct" ? game.scoring.exitCode : "000000";
          if (game.submitExitCode(code)) {
            finish();
          } else {
            options.showNotice(text.stub.codeRejected);
            openExitCode(); // a wrong code can be retried
          }
        },
      ),
    );
  }

  return {
    get isOpen(): boolean {
      return closeCurrent !== null;
    },
    start(): void {
      if (closeCurrent || game.state !== "LOCKDOWN") {
        return;
      }
      if (game.phase === "EXPLORE") {
        game.beginInteraction();
        openChoices();
      } else if (game.phase === "INTERACT") {
        openChoices();
      } else if (game.phase === "EXIT_CODE") {
        openExitCode();
      }
    },
    reset(): void {
      if (closeCurrent) {
        finish();
      }
    },
  };
}
