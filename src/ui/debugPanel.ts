/**
 * debugPanel.ts — developer and researcher tools, shown only with ?debug=1.
 *
 *   - jump to any state or scenario
 *   - set the timer, add a breach, apply an outcome, use a hint
 *   - live readout: state, phase, position, frame rate
 *
 * It also understands a small script in the address bar, so a test case can be
 * opened with one link, for example:
 *
 *   ?debug=1&do=lockdown,safe,unsafe,time:185
 *
 * Commands: lockdown · scenario:N (1–6) · safe · partly · unsafe · breach · hint
 *           time:SECONDS · code · state:NAME · progress · pause · reset
 *
 * This panel is a tool, not part of the game, so its labels are not in text.json.
 */
import type { Game } from "../core/Game";
import { GAME_STATES, type GameStateName, type LockdownPhase } from "../core/GameState";
import type { Outcome } from "../core/types";
import { el } from "./dom";

export interface DebugPanelOptions {
  /** Extra readout lines (player position, frame rate). */
  getWorldInfo: () => string;
  /** Open the pause menu (the same as pressing Esc). */
  openPause: () => void;
  /** Open or close the Tab progress panel. */
  toggleProgress: () => void;
  /** Turn "pause when the mouse is released" on or off. */
  setAutoPause: (enabled: boolean) => void;
}

export interface DebugPanel {
  /** Run a comma-separated script such as "lockdown,safe,time:185". */
  runScript(script: string): void;
}

export function createDebugPanel(
  uiRoot: HTMLElement,
  game: Game,
  options: DebugPanelOptions,
): DebugPanel {
  // ---------------------------------------------------------------- actions

  /**
   * Reads the phase through a function call. TypeScript otherwise assumes the
   * phase cannot have changed since the last `if`, although the game methods change it.
   */
  const currentPhase = (): LockdownPhase => game.phase;

  /** Applies an outcome to the current scenario and skips the sequences after it. */
  function applyOutcome(outcome: Outcome): void {
    if (game.state !== "LOCKDOWN") {
      return;
    }
    if (game.phase === "EXPLORE") {
      game.beginInteraction();
    }
    if (game.phase !== "INTERACT") {
      return;
    }
    game.resolveOutcome(outcome);
    if (game.state !== "LOCKDOWN") {
      return; // the third breach or the time penalty ended the game
    }
    if (currentPhase() === "CONSEQUENCE") {
      game.finishConsequence();
    }
    game.finishDebrief(); // unsafe → back to INTERACT for the retry
    if (currentPhase() === "CLUE") {
      game.finishClue();
    }
  }

  function startLockdown(): void {
    if (game.state !== "TUTORIAL") {
      game.debugJumpToState("TUTORIAL");
    }
    game.startLockdown();
  }

  function enterExitCode(): void {
    if (!game.submitExitCode(game.scoring.exitCode)) {
      console.info("[SAERG debug] Exit code refused: finish all six scenarios first.");
    }
  }

  function runCommand(command: string): void {
    const [name, argument] = command.trim().split(":");
    switch (name) {
      case "lockdown":
        return startLockdown();
      case "scenario":
        return game.debugJumpToScenario(Number(argument) - 1);
      case "safe":
      case "partly":
      case "unsafe":
        return applyOutcome(name);
      case "breach":
        return game.debugAddBreach();
      case "hint":
        return void game.useHint();
      case "time":
        return game.debugSetTimeLeft(Number(argument));
      case "code":
        return enterExitCode();
      case "state":
        if (GAME_STATES.includes(argument as GameStateName)) {
          game.debugJumpToState(argument as GameStateName);
        }
        return;
      case "progress":
        return options.toggleProgress();
      case "pause":
        return options.openPause();
      case "reset":
        return game.debugReset();
      default:
        console.warn(`[SAERG debug] Unknown command "${command}"`);
    }
  }

  // ------------------------------------------------------------------ panel
  const panel = el("aside", "debug-panel");
  panel.append(el("h2", "", "Debug"));

  const readout = el("pre", "debug-readout");
  panel.append(readout);

  const row = (...children: HTMLElement[]): HTMLElement => {
    const element = el("div", "debug-row");
    element.append(...children);
    return element;
  };
  const button = (label: string, action: () => void): HTMLButtonElement => {
    const element = el("button", "", label);
    element.type = "button";
    element.addEventListener("click", () => {
      action();
      element.blur(); // keep WASD / E working after a click
    });
    return element;
  };

  // Jump to state.
  const stateSelect = el("select");
  stateSelect.setAttribute("aria-label", "State");
  for (const state of GAME_STATES) {
    const option = el("option", "", state);
    option.value = state;
    stateSelect.append(option);
  }
  panel.append(
    row(
      stateSelect,
      button("Go to state", () => game.debugJumpToState(stateSelect.value as GameStateName)),
    ),
  );

  // Jump to scenario.
  const scenarioSelect = el("select");
  scenarioSelect.setAttribute("aria-label", "Scenario");
  game.scenarios.forEach((scenario, index) => {
    const option = el("option", "", `${index + 1} ${scenario.id}`);
    option.value = String(index);
    scenarioSelect.append(option);
  });
  panel.append(
    row(
      scenarioSelect,
      button("Go to scenario", () => game.debugJumpToScenario(Number(scenarioSelect.value))),
    ),
  );

  panel.append(
    row(
      button("Start lockdown", startLockdown),
      button("Reset", () => game.debugReset()),
    ),
  );

  // Outcomes.
  panel.append(
    row(
      button("Safe", () => applyOutcome("safe")),
      button("Partly", () => applyOutcome("partly")),
      button("Unsafe", () => applyOutcome("unsafe")),
    ),
  );
  panel.append(
    row(
      button("Add breach", () => game.debugAddBreach()),
      button("Use hint", () => void game.useHint()),
      button("Enter code", enterExitCode),
    ),
  );

  // Timer.
  const timeInput = el("input");
  timeInput.type = "number";
  timeInput.min = "0";
  timeInput.max = "1200";
  timeInput.value = "185";
  timeInput.setAttribute("aria-label", "Seconds left");
  panel.append(
    row(
      timeInput,
      button("Set timer (s)", () => game.debugSetTimeLeft(Number(timeInput.value))),
    ),
  );
  panel.append(
    row(
      button("3:05", () => game.debugSetTimeLeft(185)),
      button("0:10", () => game.debugSetTimeLeft(10)),
      button("−60 s", () => game.debugSetTimeLeft(game.timer.timeLeft - 60)),
    ),
  );

  // Pause behaviour.
  const autoPauseLabel = el("label", "debug-check");
  const autoPause = el("input");
  autoPause.type = "checkbox";
  autoPause.checked = false;
  autoPause.addEventListener("change", () => options.setAutoPause(autoPause.checked));
  autoPauseLabel.append(autoPause, el("span", "", "Pause when Esc releases the mouse"));
  panel.append(autoPauseLabel, row(button("Open pause menu", options.openPause)));

  uiRoot.append(panel);
  // With the panel open you need the mouse free without pausing, so start with auto-pause off.
  options.setAutoPause(false);

  // Refresh the readout 4 times a second.
  window.setInterval(() => {
    const snapshot = game.snapshot();
    readout.textContent =
      `${snapshot.state}` +
      (snapshot.state === "LOCKDOWN"
        ? ` · ${snapshot.scenarioNumber}/${snapshot.scenarioCount} ${game.currentScenario.id} · ${snapshot.phase}`
        : "") +
      `\n${options.getWorldInfo()}`;
  }, 250);

  return {
    runScript(script: string): void {
      script
        .split(",")
        .filter((command) => command.trim() !== "")
        .forEach(runCommand);
    },
  };
}
