/**
 * scenarioFakes.ts — stand-ins for the page, so the ScenarioRunner can be
 * tested without a browser. Each fake simply remembers what it was asked to do.
 */
import { Game } from "../src/core/Game";
import { RULES } from "../src/core/rules";
import type { DayInfo } from "../src/core/types";
import { ScenarioRunner } from "../src/scenarios/ScenarioRunner";
import type {
  ConsequenceDef,
  DebriefData,
  FlagMark,
  NodeDef,
  PresentedOption,
  RunnerUi,
  ScenarioDef,
  ScenarioEvent,
  ScenarioOverlay,
  WorldTarget,
} from "../src/scenarios/types";
import scenariosJson from "../src/data/scenarios.json";

export const SCENARIO_DEFS = scenariosJson.scenarios as unknown as ScenarioDef[];
export const DAY_DEFS = scenariosJson.days as DayInfo[];

export function scenarioDef(id: string): ScenarioDef {
  const scenario = SCENARIO_DEFS.find((entry) => entry.id === id);
  if (!scenario) {
    throw new Error(`No scenario "${id}"`);
  }
  return scenario;
}

/** Lets every pending promise and zero-delay timer run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** An overlay that records what the runner tells it. */
export class FakeOverlay implements ScenarioOverlay {
  visible = false;
  disposed = false;
  canLeave = false;
  inspectMode = false;
  views: (string | undefined)[] = [];
  messages: string[] = [];
  spoken: string[] = [];
  said: string[] = [];
  options: PresentedOption[] = [];
  marks: { flagId: string; mark: FlagMark }[] = [];

  onFlagInspected: (flagId: string) => void = () => {};
  onLeave: () => void = () => {};
  onInspectToggle: () => void = () => {};

  show(): void {
    this.visible = true;
  }
  hide(): void {
    this.visible = false;
  }
  dispose(): void {
    this.disposed = true;
    this.visible = false;
  }
  presentNode(node: NodeDef): Promise<void> {
    this.views.push(node.view);
    this.messages.push(...(node.messages ?? []).map((message) => message.id));
    return Promise.resolve();
  }
  lineSpoken(voiceId: string): void {
    this.spoken.push(voiceId);
  }
  playerSaid(text: string): void {
    this.said.push(text);
  }
  setOptions(_prompt: string | undefined, options: PresentedOption[]): void {
    this.options = options;
  }
  setInspectMode(on: boolean): void {
    this.inspectMode = on;
  }
  markFlag(flagId: string, mark: FlagMark): void {
    this.marks.push({ flagId, mark });
  }
  clearDebriefMarks(): void {
    this.marks = this.marks.filter((entry) => entry.mark !== "debrief");
  }
  setCanLeave(canLeave: boolean): void {
    this.canLeave = canLeave;
  }

  /** IDs of the options currently offered. */
  get optionIds(): string[] {
    return this.options.map((option) => option.id);
  }
}

/** Everything a test needs to drive one scenario. */
export interface Harness {
  game: Game;
  runner: ScenarioRunner;
  /** The overlay created most recently. */
  overlay: () => FakeOverlay;
  consequences: ConsequenceDef[];
  debriefs: DebriefData[];
  clues: { speaker?: string; text: string }[];
  /** Voice IDs in the order they were played. */
  played: string[];
  /** Everything the runner announced to the 3D hooks. */
  events: ScenarioEvent[];
  /** Objects in the office that currently choose an option, and the instruction shown. */
  worldTargets: () => WorldTarget[];
  instruction: () => string | undefined;
  /** IDs of the options that can be chosen right now (buttons, controls or objects). */
  offeredIds: () => string[];
  /** Whether a scenario panel is open, as last reported to the UI. */
  overlayOpen: () => boolean;
  /** Clicks an option by id and lets the story move on. */
  choose(optionId: string): Promise<void>;
}

/**
 * Creates a game that is in LOCKDOWN at the given scenario, with the runner
 * already started on it. Waiting and speaking finish instantly.
 */
export async function startScenario(scenarioId: string): Promise<Harness> {
  const game = new Game(SCENARIO_DEFS, RULES, DAY_DEFS);
  game.debugJumpToScenario(SCENARIO_DEFS.findIndex((entry) => entry.id === scenarioId));

  const overlays: FakeOverlay[] = [];
  const consequences: ConsequenceDef[] = [];
  const debriefs: DebriefData[] = [];
  const clues: { speaker?: string; text: string }[] = [];
  const played: string[] = [];
  const events: ScenarioEvent[] = [];
  let worldTargets: WorldTarget[] = [];
  let instruction: string | undefined;
  let overlayOpen = false;

  const ui: RunnerUi = {
    createOverlay: () => {
      const overlay = new FakeOverlay();
      overlays.push(overlay);
      return overlay;
    },
    setOverlayOpen: (open) => (overlayOpen = open),
    setWorldTargets: (targets, text) => {
      worldTargets = targets;
      instruction = text;
    },
    notify: (event) => events.push(event),
    showConsequence: (consequence, _wait, onDone) => {
      consequences.push(consequence);
      setTimeout(onDone, 0);
      return () => {};
    },
    showDebrief: (data, onReveal, onContinue) => {
      debriefs.push(data);
      data.flags.forEach((flag) => onReveal(flag.id));
      setTimeout(onContinue, 0);
      return () => {};
    },
    showClue: (speaker, text) => clues.push({ speaker, text }),
  };

  const runner = new ScenarioRunner({
    game,
    scenarios: SCENARIO_DEFS,
    ui,
    voice: {
      play: (voiceId) => {
        played.push(voiceId);
        return Promise.resolve();
      },
      stop: () => {},
    },
    wait: () => Promise.resolve(),
  });

  runner.start();
  await settle();

  const overlay = (): FakeOverlay => overlays[overlays.length - 1];
  return {
    game,
    runner,
    overlay,
    consequences,
    debriefs,
    clues,
    played,
    events,
    worldTargets: () => worldTargets,
    instruction: () => instruction,
    offeredIds: () => runner.currentOptions().map((option) => option.id),
    overlayOpen: () => overlayOpen,
    async choose(optionId: string): Promise<void> {
      // An option is either a button / control of the overlay, or an object in the office.
      const option =
        overlay().options.find((entry) => entry.id === optionId) ??
        worldTargets.find((entry) => entry.optionId === optionId);
      if (!option) {
        const offered = runner.currentOptions().map((entry) => entry.id);
        throw new Error(
          `Option "${optionId}" is not offered now. Offered: ${offered.join(", ") || "none"}`,
        );
      }
      option.choose();
      await settle();
    },
  };
}
