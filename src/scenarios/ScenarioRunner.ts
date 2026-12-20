/**
 * ScenarioRunner.ts — plays ANY scenario from scenarios.json (CLAUDE.md Section 9).
 *
 * For the current scenario it:
 *   1. opens the scenario's overlay (email client, chat, call screen, ...),
 *   2. walks the decision tree: plays voice lines, shows options, runs idle timers,
 *   3. records red flags the player finds in inspect mode,
 *   4. applies the outcome through the Game (score, breach, time),
 *   5. plays the consequence (if unsafe), the debrief and the clue, then advances.
 *
 * Some nodes are played in the 3D office instead of an overlay: the player
 * walks to an object and presses E (carry the USB drive to the IT drop box).
 * These are called "roam" nodes.
 *
 * The runner contains NO game rules (those are in src/core/), NO page code
 * (overlays and src/ui/) and NO 3D code (src/scenarios/hooks/). It only decides
 * WHAT happens NEXT. Everything it needs comes through the `RunnerUi` interface,
 * which is why the unit tests can play every path of every scenario without a browser.
 */
import type { Game } from "../core/Game";
import type { OutcomeResult } from "../core/types";
import {
  BACK,
  isRoamNode,
  type Closer,
  type NodeDef,
  type OptionDef,
  type RunnerUi,
  type ScenarioDef,
  type ScenarioOverlay,
  type VoicePlayer,
  type WaitFn,
} from "./types";

export interface ScenarioRunnerOptions {
  game: Game;
  scenarios: ScenarioDef[];
  ui: RunnerUi;
  voice: VoicePlayer;
  wait: WaitFn;
}

/** The state of the scenario being played. Kept while the player steps away. */
interface Run {
  scenario: ScenarioDef;
  overlay: ScenarioOverlay;
  nodeId: string;
  /** The node before this one, for "@back". */
  previousNodeId: string | null;
  /** True if the last finishing choice was a report (changes the clue). */
  reported: boolean;
  inspectMode: boolean;
}

export class ScenarioRunner {
  private readonly game: Game;
  private readonly ui: RunnerUi;
  private readonly voice: VoicePlayer;
  private readonly wait: WaitFn;
  private readonly scenarios = new Map<string, ScenarioDef>();

  private run: Run | null = null;
  /** True while the overlay is on screen. */
  private open = false;
  /** True while the scenario continues in the 3D office (a roam node). */
  private roaming = false;
  /** Closes the consequence or debrief panel, if one is showing. */
  private closePanel: Closer | null = null;
  /**
   * Increased whenever the story moves on. Slow steps (waiting, speaking) check
   * it afterwards and stop if it changed, so an old step can never interfere.
   */
  private step = 0;
  /** The options available right now (empty while lines are still being spoken). */
  private offeredOptions: OptionDef[] = [];

  constructor(options: ScenarioRunnerOptions) {
    this.game = options.game;
    this.ui = options.ui;
    this.voice = options.voice;
    this.wait = options.wait;
    options.scenarios.forEach((scenario) => this.scenarios.set(scenario.id, scenario));
  }

  /** True if the current scenario has a decision tree this runner can play. */
  canRunCurrent(): boolean {
    const scenario = this.scenarios.get(this.game.currentScenario.id);
    return Boolean(scenario?.nodes && scenario.startNode && scenario.overlay);
  }

  /** True while an overlay or panel of the scenario is on screen. */
  get isOpen(): boolean {
    return this.open;
  }

  /** True while the scenario continues in the office (the player is carrying something, etc.). */
  get isRoaming(): boolean {
    return this.roaming;
  }

  /** The player pressed E on the current scenario's object. */
  start(): void {
    if (this.open || this.roaming || this.game.state !== "LOCKDOWN" || !this.canRunCurrent()) {
      return;
    }
    const scenario = this.scenarios.get(this.game.currentScenario.id) as ScenarioDef;

    if (this.game.phase === "EXPLORE") {
      this.game.beginInteraction();
    } else if (this.game.phase !== "INTERACT") {
      return;
    }

    // Returning after "Step away" continues where the player left off.
    const resuming = this.run?.scenario.id === scenario.id;
    if (!resuming) {
      this.disposeRun();
      const overlay = this.ui.createOverlay(scenario);
      this.run = {
        scenario,
        overlay,
        nodeId: scenario.startNode as string,
        previousNodeId: null,
        reported: false,
        inspectMode: false,
      };
      overlay.onFlagInspected = (flagId) => this.inspectFlag(flagId);
      overlay.onLeave = () => this.leave();
      overlay.onInspectToggle = () => this.toggleInspect();
    }

    void this.enterNode((this.run as Run).nodeId, { replay: !resuming });
  }

  /** Close everything at once (the game ended, or the debug panel changed the state). */
  reset(): void {
    this.step += 1;
    this.voice.stop();
    this.closePanel?.();
    this.closePanel = null;
    this.offeredOptions = [];
    const scenarioId = this.run?.scenario.id;
    this.disposeRun();
    this.ui.setWorldTargets([]);
    this.roaming = false;
    if (this.open) {
      this.open = false;
      this.ui.setOverlayOpen(false);
    }
    if (scenarioId) {
      this.ui.notify({ type: "aborted", scenarioId });
    }
  }

  /** I key or the Inspect button. */
  toggleInspect(): void {
    if (this.run && this.open) {
      this.run.inspectMode = !this.run.inspectMode;
      this.run.overlay.setInspectMode(this.run.inspectMode);
    }
  }

  /** A hint was used: point at the red flag in the overlay. */
  showHint(flagId: string): void {
    this.run?.overlay.markFlag(flagId, "hint");
  }

  /** For the debug panel and tests: the options available right now. */
  currentOptions(): OptionDef[] {
    return this.offeredOptions;
  }

  /**
   * Chooses an option of the current node by its id, as if its button was clicked.
   * Used by the debug panel. Returns false if the option is not offered right now.
   */
  chooseOption(optionId: string): boolean {
    const option = this.offeredOptions.find((entry) => entry.id === optionId);
    if (!option || !this.run) {
      return false;
    }
    void this.choose(this.run.nodeId, option);
    return true;
  }

  // ------------------------------------------------------------------ nodes

  /** Puts the overlay on screen (frees the mouse) or takes it off (the player walks). */
  private setOverlayShown(run: Run, shown: boolean): void {
    if (shown) {
      run.overlay.show();
    } else {
      run.overlay.hide();
    }
    if (this.open !== shown) {
      this.open = shown;
      this.ui.setOverlayOpen(shown);
    }
  }

  /**
   * Shows a node.
   * @param replay false when returning to a node (retry, "@back", stepping back in):
   *               its messages and voice lines are not played again.
   */
  private async enterNode(nodeId: string, options: { replay: boolean }): Promise<void> {
    const run = this.run;
    const node = run?.scenario.nodes?.[nodeId];
    if (!run || !node) {
      return;
    }
    const myStep = ++this.step;
    const stale = (): boolean => myStep !== this.step || this.run !== run;

    if (nodeId !== run.nodeId) {
      run.previousNodeId = run.nodeId;
      run.nodeId = nodeId;
    }
    this.voice.stop();
    this.offeredOptions = [];
    run.overlay.setOptions(undefined, []);
    // The player may only step away from a node that offers real choices,
    // never in the middle of a ringing phone or an automatic step.
    run.overlay.setCanLeave(false);
    this.ui.setWorldTargets([]);

    const roam = isRoamNode(node);
    this.roaming = roam;
    this.setOverlayShown(run, !roam);
    this.ui.notify({ type: "node", scenarioId: run.scenario.id, nodeId });

    if (options.replay) {
      if (node.waitMs) {
        await run.overlay.presentNode({ ...node, messages: [] }, this.wait);
        await this.wait(node.waitMs);
        if (stale()) return;
      }
      await run.overlay.presentNode(node, this.wait);
      if (stale()) return;
      for (const voiceId of node.speakerLines ?? []) {
        run.overlay.lineSpoken(voiceId);
        await this.voice.play(voiceId);
        if (stale()) return;
      }
    } else {
      // Returning: show the right view, but skip the messages and the speech.
      await run.overlay.presentNode({ ...node, messages: [], speakerLines: [] }, this.wait);
      if (stale()) return;
    }

    if (node.autoNext) {
      void this.enterNode(node.autoNext, { replay: true });
      return;
    }

    this.offeredOptions = node.options;
    const choose = (option: OptionDef) => () => void this.choose(nodeId, option);

    if (roam) {
      // The options are objects in the office. The player walks to one and presses E.
      this.ui.setWorldTargets(
        node.options
          .filter((option) => option.target)
          .map((option) => ({
            optionId: option.id,
            objectId: option.target as string,
            prompt: option.label,
            choose: choose(option),
          })),
        node.prompt,
      );
    } else {
      const canLeave = run.scenario.overlay === "email" || run.scenario.overlay === "chat";
      run.overlay.setCanLeave(canLeave || run.scenario.overlay === "item");
      run.overlay.setOptions(
        node.prompt,
        node.options.map((option) => ({
          id: option.id,
          label: option.label,
          control: option.control,
          choose: choose(option),
        })),
      );
    }
    void this.watchIdle(node, myStep);
  }

  /** Plays the node's idle line once if the player does nothing for a while. */
  private async watchIdle(node: NodeDef, myStep: number): Promise<void> {
    if (!node.idle) {
      return;
    }
    await this.wait(node.idle.afterMs);
    if (myStep !== this.step || !this.run) {
      return; // the player chose something in the meantime
    }
    this.run.overlay.lineSpoken(node.idle.voice);
    await this.voice.play(node.idle.voice);
  }

  // ---------------------------------------------------------------- choices

  private async choose(nodeId: string, option: OptionDef): Promise<void> {
    const run = this.run;
    if (!run || run.nodeId !== nodeId || this.game.phase !== "INTERACT") {
      return;
    }
    const myStep = ++this.step; // cancels the idle timer and any line still playing
    const stale = (): boolean => myStep !== this.step || this.run !== run;

    this.voice.stop();
    this.offeredOptions = [];
    run.overlay.setOptions(undefined, []);
    run.overlay.setCanLeave(false);
    this.ui.setWorldTargets([]);
    this.game.recordChoice(nodeId, option.id, option.outcome);
    this.ui.notify({ type: "option", scenarioId: run.scenario.id, nodeId, optionId: option.id });

    if (option.say) {
      run.overlay.playerSaid(option.say);
    }
    if (option.feedbackVoice) {
      run.overlay.lineSpoken(option.feedbackVoice);
      await this.voice.play(option.feedbackVoice);
      if (stale()) return;
    }

    if (option.outcome) {
      this.resolve(run, option);
    } else if (option.next === BACK) {
      void this.enterNode(run.previousNodeId ?? nodeId, { replay: false });
    } else if (option.next) {
      void this.enterNode(option.next, { replay: true });
    }
  }

  /** A choice ended the attempt: apply the rules, then consequence and debrief. */
  private resolve(run: Run, option: OptionDef): void {
    run.reported = Boolean(option.report);
    if (option.report && option.outcome === "safe") {
      this.game.recordReport(option.report);
    }
    const result = this.game.resolveOutcome(option.outcome ?? "partly");
    if (this.game.state !== "LOCKDOWN") {
      this.reset(); // the third breach or the time penalty ended the game
      return;
    }

    // From here on a panel is on screen, even if the choice was made in the office.
    this.roaming = false;
    if (!this.open) {
      this.open = true;
      this.ui.setOverlayOpen(true);
    }

    const consequence = option.consequenceId
      ? run.scenario.consequences?.[option.consequenceId]
      : undefined;
    if (result.breach && consequence && option.consequenceId) {
      run.overlay.hide();
      this.ui.notify({
        type: "consequence",
        scenarioId: run.scenario.id,
        consequenceId: option.consequenceId,
      });
      const request = {
        scenarioId: run.scenario.id,
        consequenceId: option.consequenceId,
        consequence,
      };
      this.closePanel = this.ui.showConsequence(request, () => {
        this.closePanel = null;
        this.game.finishConsequence();
        this.debrief(run, result, option);
      });
    } else {
      if (result.breach) {
        this.game.finishConsequence();
      }
      this.debrief(run, result, option);
    }
  }

  private debrief(run: Run, result: OutcomeResult, option: OptionDef): void {
    const scenario = run.scenario;
    const found = this.game.scoring.flagsFound(scenario.id);
    const order = scenario.debrief.flagsOrder ?? scenario.redFlags.map((flag) => flag.id);
    const flags = order
      .map((flagId) => scenario.redFlags.find((flag) => flag.id === flagId))
      .filter((flag) => flag !== undefined)
      .map((flag) => ({ id: flag.id, text: flag.text, found: found.includes(flag.id) }));

    // The overlay is shown beside the debrief so each red flag can be highlighted on it.
    run.overlay.show();
    run.overlay.setInspectMode(false);
    run.inspectMode = false;

    this.closePanel = this.ui.showDebrief(
      { scenario, result, tip: option.tip, flags },
      (flagId) => run.overlay.markFlag(flagId, "debrief"),
      () => {
        this.closePanel = null;
        this.afterDebrief(run, result);
      },
    );
  }

  private afterDebrief(run: Run, result: OutcomeResult): void {
    this.game.finishDebrief();
    if (this.game.phase === "INTERACT") {
      // Unsafe choice: retry from the last decision point (the node it was made at).
      run.overlay.clearDebriefMarks();
      void this.enterNode(run.nodeId, { replay: false });
      return;
    }

    // Finished: close the overlay, show the clue, move to the next scenario
    // (or, after the last scenario, on to the exit keypad).
    const scenarioId = run.scenario.id;
    const clue = run.scenario.clue;
    const reported = run.reported;
    this.disposeRun();
    this.open = false;
    this.roaming = false;
    if (this.game.phase === "CLUE") {
      if (clue) {
        const version = reported && clue.ifReported ? clue.ifReported : clue;
        this.ui.showClue(version.speaker, version.text);
      }
      this.game.finishClue();
    }
    this.ui.notify({ type: "finished", scenarioId, outcome: result.outcome });
    this.ui.setOverlayOpen(false);
  }

  // ------------------------------------------------------------ small things

  /** The player hovered a red flag's anchor in inspect mode. */
  private inspectFlag(flagId: string): void {
    if (this.run?.inspectMode && this.game.revealFlag(flagId)) {
      this.run.overlay.markFlag(flagId, "found");
    }
  }

  /** "Step away": close the overlay but remember where the player was. */
  private leave(): void {
    if (!this.run || !this.open || this.game.phase !== "INTERACT") {
      return;
    }
    this.step += 1;
    this.voice.stop();
    this.offeredOptions = [];
    this.run.overlay.hide();
    this.open = false;
    this.game.cancelInteraction();
    this.ui.setOverlayOpen(false);
  }

  private disposeRun(): void {
    this.run?.overlay.dispose();
    this.run = null;
  }
}
