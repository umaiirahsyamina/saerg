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
 * Commands that change the game directly:
 *   lockdown · scenario:N (1–6, counted over both days: 4–6 are Day 2) · safe · partly
 *   unsafe · breach · hint · time:SECONDS · code (types the day's code) · state:NAME
 *   endseq (skip the exit/failure scene) · nextday (Day 1 complete → Day 2) · reset
 * Commands that play a scenario the way a player would:
 *   interact           open the current scenario (like pressing E on its object)
 *   use:OBJECT         press E on any object by its id in assets.json, e.g. use:itDropBox
 *   hover:SELECTOR     point the mouse at a page element (reveals a red flag in inspect mode)
 *   option:ID          choose an option by its id from scenarios.json (waits until it is offered)
 *   click:SELECTOR     click a page element, e.g. click:.debrief .menu-button (waits until it can be clicked)
 *   key:CODE           press a key, e.g. key:Digit2 or key:KeyI
 *   wait:MILLISECONDS  pause the script
 *   cam:X Z LX LY LZ   put the player at (X, Z) looking at (LX, LY, LZ), mid-script
 *   progress · pause   open the Tab panel / the pause menu
 *   probe              note which element is under the middle of the screen (body data-probe)
 *   voice:ID           play one voice line with its subtitle, e.g. voice:RAH_02
 *   voices             play all 33 voice lines in order
 *   voicecheck         load every voice file and note its length (body data-voicecheck)
 *   consequence:ID     play a scenario's animated consequence on its own, e.g. consequence:baiting
 *                      (no breach is added; Day 2 scenarios switch to the pantry)
 *   consent:NAME       give consent with a participant name (analytics starts recording)
 *   waitfor:STATE      wait (up to 2 minutes) until the game reaches a state, e.g. waitfor:ENDING
 *   fps:SECONDS        measure the average frame rate (body data-fps)
 *   snapshot           note digits, XP, breaches and the event log (body data-snapshot)
 *   analytics          note the analytics queue state (body data-analytics)
 *
 * Add &fast=1 to make speech, typing and waits inside scenarios 20 times faster.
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
  /** Called before every debug action, to close any scenario panel that is open. */
  beforeAction: () => void;
  /** Open the current scenario (the same as pressing E on its object). */
  startScenario: () => void;
  /** Choose an option of the open scenario by id. Returns false if it is not offered now. */
  chooseOption: (optionId: string) => boolean;
  /** Press E on an object by its id in assets.json. */
  useObject: (objectId: string) => void;
  /** Use a hint (the same as pressing H). */
  useHint: () => void;
  /** Debug shortcut: give consent with this participant name, so analytics records. */
  startSession: (participantCode: string) => void;
  /** One line about the analytics queue, for the readout and the "analytics" command. */
  analyticsInfo: () => string;
  /** Average frame rate over some seconds, as one line of text. */
  measureFps: (seconds: number) => Promise<string>;
  /** The game's state as JSON (for checking test-plan paths). */
  snapshot: () => string;
  /** All voice IDs, for the voice tester. */
  voiceIds: string[];
  /** Plays one voice line with its subtitle; resolves when it has finished. */
  playVoice: (voiceId: string) => Promise<void>;
  stopVoice: () => void;
  /** Loads every voice file and returns "ID:seconds" pairs (or "ID:MISSING"). */
  checkVoices: () => Promise<string>;
  /** Open the pause menu (the same as pressing Esc). */
  openPause: () => void;
  /** Open or close the Tab progress panel. */
  toggleProgress: () => void;
  /** Turn "pause when the mouse is released" on or off. */
  setAutoPause: (enabled: boolean) => void;
  /** Puts the player at floor point (x, z), looking at (lookX, lookY, lookZ). */
  placePlayer: (values: number[]) => void;
  /** Play a scenario's animated consequence on its own (Milestone 10). */
  playConsequence: (scenarioId: string) => void;
}

export interface DebugPanel {
  /** Run a comma-separated script such as "lockdown,safe,time:185". */
  runScript(script: string): Promise<void>;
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
      return; // a full Breach Meter or the time penalty ended the day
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
      console.info("[SAERG debug] Exit code refused: finish the day's three scenarios first.");
    }
  }

  /** How long "option:" and "click:" keep trying before giving up. */
  const PATIENCE_MS = 20000;
  const pause = (milliseconds: number): Promise<void> =>
    new Promise((resolve) => window.setTimeout(resolve, milliseconds));

  /** Tries something every 100 ms until it succeeds or patience runs out. */
  async function retry(
    attempt: () => boolean,
    what: string,
    patienceMs = PATIENCE_MS,
  ): Promise<void> {
    for (let waited = 0; waited < patienceMs; waited += 100) {
      if (attempt()) {
        return;
      }
      await pause(100);
    }
    console.warn(`[SAERG debug] Gave up waiting for ${what}`);
  }

  /** Plays every voice line in order, stopping if another line is started meanwhile. */
  let voiceRun = 0;
  async function playAllVoices(): Promise<void> {
    const mine = ++voiceRun;
    for (const voiceId of options.voiceIds) {
      if (mine !== voiceRun) return;
      await options.playVoice(voiceId);
    }
  }

  async function runCommand(command: string): Promise<void> {
    // Split at the first ":" only, so the argument may itself contain colons.
    const separator = command.indexOf(":");
    const name = (separator < 0 ? command : command.slice(0, separator)).trim();
    const argument = separator < 0 ? "" : command.slice(separator + 1).trim();
    // Most commands change the game directly, so close any open scenario panel first.
    // The commands in this list are the ones that work WITH an open panel.
    if (
      ![
        "interact",
        "probe",
        "voice",
        "voices",
        "voicecheck",
        "consent",
        "waitfor",
        "fps",
        "snapshot",
        "analytics",
        "use",
        "hover",
        "option",
        "key",
        "click",
        "wait",
        "hint",
        "progress",
        "pause",
      ].includes(name)
    ) {
      options.beforeAction();
    }
    switch (name) {
      case "interact":
        return options.startScenario();
      case "fps":
        document.body.dataset.fps = await options.measureFps(Number(argument) || 5);
        console.info("[SAERG debug]", document.body.dataset.fps);
        return;
      case "snapshot":
        document.body.dataset.snapshot = options.snapshot();
        console.info("[SAERG debug] snapshot", document.body.dataset.snapshot);
        return;
      case "waitfor":
        // Waits (up to 2 minutes) until the game reaches a state, e.g. waitfor:ENDING.
        return retry(() => game.state === argument, `state ${argument}`, 120000);
      case "consent":
        return options.startSession(argument || "DEBUG01");
      case "analytics":
        document.body.dataset.analytics = options.analyticsInfo();
        return;
      case "consequence":
        return options.playConsequence(argument);
      case "voice":
        return options.playVoice(argument);
      case "voices":
        return playAllVoices();
      case "voicecheck":
        document.body.dataset.voicecheck = await options.checkVoices();
        console.info("[SAERG debug] Voice check:", document.body.dataset.voicecheck);
        return;
      case "probe": {
        // Records which element a click in the middle of the screen would land on.
        // In the 3D states it must be the game canvas, or the mouse cannot be captured.
        const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        document.body.dataset.probe = hit
          ? `${hit.tagName.toLowerCase()}#${hit.id}.${hit.className}`
          : "nothing";
        return;
      }
      case "use":
        return options.useObject(argument);
      case "hover":
        return retry(() => {
          const element = document.querySelector<HTMLElement>(argument);
          element?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
          return Boolean(element);
        }, `element "${argument}"`);
      case "option":
        return retry(() => options.chooseOption(argument), `option "${argument}"`);
      case "click":
        // Clicks the first element matching a CSS selector, once it exists and is enabled.
        return retry(() => {
          const element = document.querySelector<HTMLElement>(argument);
          if (!element || (element as HTMLButtonElement).disabled || element.closest("[hidden]")) {
            return false;
          }
          element.click();
          return true;
        }, `element "${argument}"`);
      case "wait":
        return pause(Number(argument));
      case "cam":
        // Spaces, not commas, because commas separate the script's commands.
        return options.placePlayer(argument.split(/\s+/).map(Number));
      case "key":
        // Pretends a key was pressed, e.g. key:Digit2 picks the second choice.
        return void window.dispatchEvent(new KeyboardEvent("keydown", { code: argument }));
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
        return options.useHint();
      case "time":
        return game.debugSetTimeLeft(Number(argument));
      case "code":
        return enterExitCode();
      case "nextday":
        // From the "Day 1 complete" screen to the Day 2 opening scene.
        if (game.state === "DAY_BREAK") {
          game.startNextDay();
        }
        return;
      case "endseq":
        // Skips the exit or failure sequence (to DAY_BREAK or ENDING).
        if (game.state === "EXIT_SEQUENCE") {
          game.finishExitSequence();
        } else if (game.state === "FAILED") {
          game.finishFailure();
        }
        return;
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
  const button = (label: string, action: () => void, keepPanels = false): HTMLButtonElement => {
    const element = el("button", "", label);
    element.type = "button";
    element.addEventListener("click", () => {
      if (!keepPanels) {
        options.beforeAction();
      }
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

  // Animated consequences (Milestone 10): watch one without making a breach.
  const consequenceSelect = el("select");
  consequenceSelect.setAttribute("aria-label", "Consequence");
  for (const scenario of game.scenarios) {
    const option = el("option", "", scenario.id);
    option.value = scenario.id;
    consequenceSelect.append(option);
  }
  panel.append(
    row(
      consequenceSelect,
      button("Play consequence", () => options.playConsequence(consequenceSelect.value)),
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
      button("Use hint", options.useHint, true),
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

  // Voice lines (Milestone 6: every line must play with the right subtitle).
  const voiceSelect = el("select");
  voiceSelect.setAttribute("aria-label", "Voice line");
  for (const voiceId of options.voiceIds) {
    const option = el("option", "", voiceId);
    option.value = voiceId;
    voiceSelect.append(option);
  }
  panel.append(
    row(
      voiceSelect,
      button(
        "Play line",
        () => {
          voiceRun += 1;
          void options.playVoice(voiceSelect.value);
        },
        true,
      ),
    ),
    row(
      button("Play all lines", () => void playAllVoices(), true),
      button(
        "Stop",
        () => {
          voiceRun += 1;
          options.stopVoice();
        },
        true,
      ),
    ),
  );

  // Pause behaviour.
  const autoPauseLabel = el("label", "debug-check");
  const autoPause = el("input");
  autoPause.type = "checkbox";
  autoPause.checked = false;
  autoPause.addEventListener("change", () => options.setAutoPause(autoPause.checked));
  autoPauseLabel.append(autoPause, el("span", "", "Pause when Esc releases the mouse"));
  panel.append(
    autoPauseLabel,
    row(
      button("Open scenario", options.startScenario, true),
      button("Pause menu", options.openPause, true),
    ),
  );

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
    async runScript(script: string): Promise<void> {
      // One command at a time, because some of them wait for the game to catch up.
      for (const command of script.split(",").filter((part) => part.trim() !== "")) {
        try {
          await runCommand(command);
        } catch (error) {
          // A mistyped command (e.g. an invalid CSS selector) must not stop the rest.
          console.warn(`[SAERG debug] Command "${command}" failed:`, error);
        }
      }
    },
  };
}
