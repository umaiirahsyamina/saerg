/**
 * types.ts — the shape of a scenario in src/data/scenarios.json (CLAUDE.md Section 7)
 * and the "contract" between the ScenarioRunner and the things it drives.
 *
 * A scenario is a DECISION TREE. Each node shows something (an email, some chat
 * messages, a few spoken lines) and offers options. Each option either leads to
 * another node (`next`) or ends the attempt with an `outcome`.
 */
import type { Outcome, OutcomeResult, RedFlag, ScenarioInfo } from "../core/types";
import type { BeatDef } from "./consequences/beats";

/** Where a safe report went (analytics event `reported`). */
export type ReportChannel = "it" | "block" | "997" | "security";

/** `next` value that returns to the node the player came from (e.g. cancelling the dialer). */
export const BACK = "@back";

/** One thing the player can do at a node. */
export interface OptionDef {
  id: string;
  /** Text on the choice button (also used in the test plan and analytics). */
  label: string;
  /**
   * If set, the option is triggered by a control that is part of the overlay
   * (e.g. the email's "Report Phishing" toolbar button) instead of a choice button.
   */
  control?: string;
  /**
   * If set, the option is chosen in the 3D office by pressing E on this object
   * (a logical ID from assets.json), e.g. carrying the USB drive to "itDropBox".
   * The label becomes the object's prompt.
   */
  target?: string;
  /** Text the player "sends" when choosing this (a chat reply). */
  say?: string;
  /** A voice line played right after choosing, before moving on. */
  feedbackVoice?: string;
  /** Go to this node next ... */
  next?: string;
  /** ... or finish the attempt with this outcome. Exactly one of the two is set. */
  outcome?: Outcome;
  /** Which consequence sequence to play for an unsafe outcome. */
  consequenceId?: string;
  /** Advice shown in the debrief. */
  tip?: string;
  /** Set on options that report the attack. */
  report?: ReportChannel;
}

/** One chat bubble (smishing scenario). */
export interface ChatMessageDef {
  /** Also the DOM id of the bubble, so a red flag can be anchored to it. */
  id: string;
  from: "them" | "me";
  text: string;
  /** "receipt" draws a fake payment receipt; "link" draws the text as a link. */
  kind?: "text" | "receipt" | "link";
}

/** One step of a decision tree. */
export interface NodeDef {
  /** Which view of the overlay to show (e.g. "email", "portal", "incoming", "dialer"). */
  view?: string;
  /** Voice IDs spoken, in order, when the node is entered. */
  speakerLines?: string[];
  /** Chat messages that arrive when the node is entered. */
  messages?: ChatMessageDef[];
  /** Question shown above the choice buttons, or the instruction while walking around. */
  prompt?: string;
  options: OptionDef[];
  /** Wait this long before anything happens (the phone ringing again after 10 s). */
  waitMs?: number;
  /** Move to this node by itself once the lines have been spoken. */
  autoNext?: string;
  /** If the player does nothing for `afterMs`, play this voice line once. */
  idle?: { afterMs: number; voice: string };
}

/** True for a node whose options are chosen by walking to objects in the office. */
export function isRoamNode(node: NodeDef): boolean {
  return node.options.some((option) => option.target);
}

/**
 * The animated consequence shown after an unsafe choice (Milestone 10).
 * Its beats are played by the scene for the scenario in src/scenarios/consequences/.
 */
export interface ConsequenceDef {
  /** Shown above the animation, e.g. "Bonus_2026.xlsx.exe". */
  title: string;
  /** The timed steps of the animation, each with its on-screen caption. */
  beats: BeatDef[];
  /** The closing message, e.g. "Your account was taken over." */
  message: string;
}

/** Everything needed to play one consequence. */
export interface ConsequenceRequest {
  scenarioId: string;
  consequenceId: string;
  consequence: ConsequenceDef;
}

/** The hand-over to the next scenario. */
export interface ClueDef {
  speaker?: string;
  text: string;
  /** A different version when the player reported the attack. */
  ifReported?: { speaker?: string; text: string };
}

export interface ScenarioRedFlag extends RedFlag {
  /**
   * DOM id (or ids) of the overlay element that reveals this flag when it is
   * hovered in inspect mode.
   */
  anchor?: string | string[];
}

/** The overlays that exist. */
export type OverlayKind = "email" | "chat" | "call" | "item" | "dialogue" | "login";

/** A full scenario entry. */
export interface ScenarioDef extends ScenarioInfo {
  redFlags: ScenarioRedFlag[];
  /** Which overlay shows this scenario. */
  overlay?: OverlayKind;
  startNode?: string;
  nodes?: Record<string, NodeDef>;
  consequences?: Record<string, ConsequenceDef>;
  clue?: ClueDef;
  /** Message shown when the scenario becomes active (only needed for the first one). */
  activation?: { notice: string };
  /** Extra content for the overlay (the inbox emails, the chat header, ...). */
  content?: unknown;
  debrief: ScenarioInfo["debrief"] & {
    /** Order in which the debrief shows the red flags. Default: the order they are listed. */
    flagsOrder?: string[];
  };
}

// --------------------------------------------------------------------------
// What the runner needs from the outside world. Everything here is an
// interface, so the unit tests can replace the page with simple fakes.
// --------------------------------------------------------------------------

/** Waits for a number of milliseconds of GAME time (it stops while paused). */
export type WaitFn = (milliseconds: number) => Promise<void>;

/** An option as handed to an overlay: what to show and what to call when chosen. */
export interface PresentedOption {
  id: string;
  label: string;
  control?: string;
  choose: () => void;
}

/** An option that is chosen by pressing E on an object in the office. */
export interface WorldTarget {
  optionId: string;
  /** Logical ID of the object (assets.json). */
  objectId: string;
  /** Prompt shown on the object, e.g. "Plug the USB drive into your computer". */
  prompt: string;
  choose: () => void;
}

/** How a red flag is shown: found by the player, pointed out by a hint, or shown in the debrief. */
export type FlagMark = "found" | "hint" | "debrief";

/** The on-screen part of a scenario (email client, chat, call screen). */
export interface ScenarioOverlay {
  show(): void;
  hide(): void;
  dispose(): void;
  /** Show a node: switch view, let chat messages arrive. Resolves when that is done. */
  presentNode(node: NodeDef, wait: WaitFn): Promise<void>;
  /** A voice line is being spoken now (the call screen adds it to its transcript). */
  lineSpoken(voiceId: string): void;
  /** Show the player's own chat reply. */
  playerSaid(text: string): void;
  /** Show these options (or bind them to the overlay's own controls). An empty list clears them. */
  setOptions(prompt: string | undefined, options: PresentedOption[]): void;
  setInspectMode(on: boolean): void;
  /** Highlight a red flag's anchor and list it. */
  markFlag(flagId: string, mark: FlagMark): void;
  /** Remove the debrief highlights before a retry. */
  clearDebriefMarks(): void;
  /** Allow or forbid "Step away". */
  setCanLeave(canLeave: boolean): void;
  /** Called by the overlay when the player hovers a red flag's anchor in inspect mode. */
  onFlagInspected: (flagId: string) => void;
  /** Called by the overlay when the player clicks "Step away". */
  onLeave: () => void;
  /** Called by the overlay when the player toggles inspect mode with its button. */
  onInspectToggle: () => void;
}

/** What the debrief shows for one red flag. */
export interface DebriefFlag {
  id: string;
  text: string;
  /** True if the player found it by inspecting. */
  found: boolean;
}

/** Everything the debrief needs. */
export interface DebriefData {
  scenario: ScenarioDef;
  result: OutcomeResult;
  tip?: string;
  flags: DebriefFlag[];
}

/**
 * Things that happen while a scenario plays. The 3D "hooks" (src/scenarios/hooks/)
 * listen to these to move NPCs, carry the USB drive, cut the camera, and so on.
 * The runner itself knows nothing about the 3D world.
 */
export type ScenarioEvent =
  | { type: "node"; scenarioId: string; nodeId: string }
  | { type: "option"; scenarioId: string; nodeId: string; optionId: string }
  | { type: "consequence"; scenarioId: string; consequenceId: string }
  /** The scenario ended with a digit (safe or partly safe). */
  | { type: "finished"; scenarioId: string; outcome: Outcome }
  /** The scenario was abandoned (game over, or a debug jump). */
  | { type: "aborted"; scenarioId: string };

/** A function that closes whatever it opened. */
export type Closer = () => void;

/** The parts of the page (and the 3D world) the runner uses. */
export interface RunnerUi {
  createOverlay(scenario: ScenarioDef): ScenarioOverlay;
  /** Tell the rest of the UI that a scenario panel is open (frees the mouse, stops walking). */
  setOverlayOpen(open: boolean): void;
  /** The objects that choose an option when the player presses E on them. Empty = none. */
  setWorldTargets(targets: WorldTarget[], instruction?: string): void;
  /** Plays the animated consequence, then calls `onDone` when the player presses Continue. */
  showConsequence(request: ConsequenceRequest, onDone: () => void): Closer;
  showDebrief(
    data: DebriefData,
    /** Called as each flag appears, so the overlay can highlight it too. */
    onReveal: (flagId: string) => void,
    onContinue: () => void,
  ): Closer;
  showClue(speaker: string | undefined, text: string): void;
  /** Something happened that the 3D hooks may want to react to. */
  notify(event: ScenarioEvent): void;
}

/** Plays voice lines (subtitles now; Milestone 6 adds the audio). */
export interface VoicePlayer {
  /** Resolves when the line has finished. */
  play(voiceId: string): Promise<void>;
  stop(): void;
}
