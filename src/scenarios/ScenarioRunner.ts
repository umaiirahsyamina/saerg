/**
 * ScenarioRunner.ts — plays ANY scenario from scenarios.json (CLAUDE.md Section 9).
 *
 * For the current scenario it:
 *   1. opens the scenario's overlay (email client, chat, call screen),
 *   2. walks the decision tree: plays voice lines, shows options, runs idle timers,
 *   3. records red flags the player finds in inspect mode,
 *   4. applies the outcome through the Game (score, breach, time),
 *   5. plays the consequence (if unsafe), the debrief and the clue, then advances.
 *
 * It contains NO game rules (those are in src/core/) and NO page code (that is
 * in the overlays and src/ui/). It only decides WHAT happens NEXT. Everything it
 * needs from the page comes through the `RunnerUi` interface, which is why the
 * unit tests can play every path of every scenario without a browser.
 */
import type { Game } from "../core/Game";
import type { OutcomeResult } from "../core/types";
import {
  BACK,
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
  /** All scenarios, including those the runner cannot play (no nodes). */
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
  /** Closes the consequence or debrief panel, if one is showing. */
  private closePanel: Closer | null = null;
  /**
   * Increased whenever the story moves on. Slow steps (waiting, speaking) check
   * it afterwards and stop if it changed, so an old step can never interfere.
   */
  private step = 0;
  /** The options on screen right now (empty while lines are still being spoken). */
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

  get isOpen(): boolean {
    return this.open;
  }

  /** The player pressed E on the current scenario's object. */
  start(): void {
    if (this.open || this.game.state !== "LOCKDOWN" || !this.canRunCurrent()) {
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

    const run = this.run as Run;
    this.open = true;
    run.overlay.show();
    this.ui.setOverlayOpen(true);
    void this.enterNode(run.nodeId, { replay: !resuming });
  }

  /** Close everything at once (the game ended, or the debug panel changed the state). */
  reset(): void {
    this.step += 1;
    this.voice.stop();
    this.closePanel?.();
    this.closePanel = null;
    this.disposeRun();
    if (this.open) {
      this.open = false;
      this.ui.setOverlayOpen(false);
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
    return this.open ? this.offeredOptions : [];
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

    run.overlay.setCanLeave(run.scenario.overlay !== "call");
    this.offeredOptions = node.options;
    run.overlay.setOptions(
      node.prompt,
      node.options.map((option) => ({
        id: option.id,
        label: option.label,
        control: option.control,
        choose: () => void this.choose(nodeId, option),
      })),
    );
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
    this.game.recordChoice(nodeId, option.id, option.outcome);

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

    const consequence = option.consequenceId
      ? run.scenario.consequences?.[option.consequenceId]
      : undefined;
    if (result.breach && consequence) {
      run.overlay.hide();
      this.closePanel = this.ui.showConsequence(consequence, this.wait, () => {
        this.closePanel = null;
        this.game.finishConsequence();
        run.overlay.show();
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

    run.overlay.setInspectMode(false);
    run.inspectMode = false;

    this.closePanel = this.ui.showDebrief(
      { scenario, result, tip: option.tip, flags },
      (flagId) => run.overlay.markFlag(flagId, "debrief"),
      () => {
        this.closePanel = null;
        this.afterDebrief(run);
      },
    );
  }

  private afterDebrief(run: Run): void {
    this.game.finishDebrief();
    if (this.game.phase === "INTERACT") {
      // Unsafe choice: retry from the last decision point (the node it was made at).
      run.overlay.clearDebriefMarks();
      void this.enterNode(run.nodeId, { replay: false });
      return;
    }

    // Finished: close the overlay, show the clue, move to the next scenario.
    const clue = run.scenario.clue;
    const reported = run.reported;
    this.disposeRun();
    this.open = false;
    if (this.game.phase === "CLUE") {
      if (clue) {
        const version = reported && clue.ifReported ? clue.ifReported : clue;
        this.ui.showClue(version.speaker, version.text);
      }
      this.game.finishClue();
    }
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
