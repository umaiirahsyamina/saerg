/**
 * BaseOverlay.ts — everything the three scenario overlays (email, chat, call)
 * have in common:
 *
 *   ┌───────────────────────────────┬────────────────────┐
 *   │  device (laptop / phone)      │  Inspect button    │
 *   │                               │  Red flags 2 / 5   │
 *   │                               │   1. found flag…   │
 *   ├───────────────────────────────┤   2. Not found yet │
 *   │  prompt + choice buttons      │  Step away         │
 *   └───────────────────────────────┴────────────────────┘
 *
 *  - INSPECT MODE: press I (or the button), then hover or Tab to a part of the
 *    screen. If that part is the "anchor" of a red flag, the flag is revealed.
 *  - OPTIONS: an option is either one of the overlay's own controls (the
 *    email's Report Phishing button) or a choice button under the device.
 *    All choice buttons look identical.
 *
 * Each overlay only has to draw its device and say what a node looks like.
 */
import text from "../../data/text.json";
import { el, fill } from "../../ui/dom";
import type {
  FlagMark,
  NodeDef,
  PresentedOption,
  ScenarioDef,
  ScenarioOverlay,
  WaitFn,
} from "../types";

export abstract class BaseOverlay implements ScenarioOverlay {
  onFlagInspected: (flagId: string) => void = () => {};
  onLeave: () => void = () => {};
  onInspectToggle: () => void = () => {};

  protected readonly root = el("div", "scenario-overlay");
  /** The laptop or phone. Subclasses draw inside it. */
  protected readonly device = el("div", "scenario-device");

  private readonly optionsArea = el("div", "scenario-options");
  private readonly inspectButton = el("button", "menu-button scenario-inspect");
  private readonly inspectNote = el("p", "screen-note", text.scenario.inspectOn);
  private readonly flagsTitle = el("h2", "scenario-flags-title");
  private readonly flagItems = new Map<string, HTMLElement>();
  private readonly leaveButton = el("button", "menu-button", text.scenario.leave);

  /** Anchor element id → red flag id. */
  private readonly anchorToFlag = new Map<string, string>();
  /** Red flag id → its anchor element ids. */
  private readonly flagToAnchors = new Map<string, string[]>();
  /** Marks applied so far, so they can be re-applied when new content appears. */
  private readonly marks = new Map<string, Set<FlagMark>>();
  /** The overlay's own controls by name, e.g. "email-report". */
  private readonly controls = new Map<string, HTMLButtonElement>();
  /** What each control does right now. */
  private readonly controlActions = new Map<string, () => void>();
  /** Options shown as choice buttons, in order (for the number keys). */
  private listedOptions: PresentedOption[] = [];

  private inspecting = false;
  private readonly onKeyDown = (event: KeyboardEvent): void => this.handleKey(event);

  constructor(
    parent: HTMLElement,
    protected readonly scenario: ScenarioDef,
    deviceClass: string,
    /** Heading of the side list, e.g. "Red flags found: {n} / {total}". */
    private readonly flagsTitleTemplate: string = text.scenario.flagsTitle,
  ) {
    this.root.hidden = true;
    this.device.classList.add(deviceClass);

    for (const flag of scenario.redFlags) {
      const anchors = [flag.anchor].flat().filter((id): id is string => Boolean(id));
      this.flagToAnchors.set(flag.id, anchors);
      anchors.forEach((anchorId) => this.anchorToFlag.set(anchorId, flag.id));
    }

    // ------------------------------------------------------ main column
    const main = el("div", "scenario-main");
    main.append(this.device, this.optionsArea);

    // ------------------------------------------------------ side column
    const side = el("aside", "panel scenario-side");
    this.inspectButton.type = "button";
    this.inspectButton.append(
      el("kbd", "", text.scenario.inspectKey),
      el("span", "", text.scenario.inspect),
    );
    this.inspectButton.setAttribute("aria-pressed", "false");
    this.inspectButton.addEventListener("click", () => this.onInspectToggle());
    this.inspectNote.hidden = true;

    const flagList = el("ol", "scenario-flags");
    for (const flag of scenario.redFlags) {
      const item = el("li", "", text.scenario.flagHidden);
      this.flagItems.set(flag.id, item);
      flagList.append(item);
    }
    this.leaveButton.type = "button";
    this.leaveButton.addEventListener("click", () => this.onLeave());

    side.append(this.inspectButton, this.inspectNote, this.flagsTitle, flagList, this.leaveButton);
    this.root.append(main, side);
    parent.append(this.root);
    this.updateFlagsTitle();

    // Inspect mode: hovering (mouse) or focusing (keyboard) an anchor reveals its flag.
    const inspect = (event: Event): void => {
      if (!this.inspecting) {
        return;
      }
      for (let node = event.target as HTMLElement | null; node; node = node.parentElement) {
        const flagId = node.id ? this.anchorToFlag.get(node.id) : undefined;
        if (flagId) {
          this.onFlagInspected(flagId);
          return;
        }
        if (node === this.root) {
          return;
        }
      }
    };
    this.root.addEventListener("mouseover", inspect);
    this.root.addEventListener("focusin", inspect);
  }

  // -------------------------------------------------- for subclasses to fill in

  abstract presentNode(node: NodeDef, wait: WaitFn): Promise<void>;

  /** A voice line is being spoken. Only the call screen shows these. */
  lineSpoken(_voiceId: string): void {}

  /** The player's own reply. Only the chat and call screens show these. */
  playerSaid(_text: string): void {}

  // ------------------------------------------------------ helpers for subclasses

  /** Makes a button of the device available as an option control. */
  protected registerControl(name: string, button: HTMLButtonElement): void {
    this.controls.set(name, button);
    button.addEventListener("click", () => this.controlActions.get(name)?.());
    button.disabled = !this.controlActions.has(name);
  }

  /** Enables exactly the controls that the current node's options use. */
  protected syncControls(): void {
    for (const [name, button] of this.controls) {
      button.disabled = !this.controlActions.has(name);
    }
  }

  /** Forget a control whose button was removed from the page. */
  protected unregisterControl(name: string): void {
    this.controls.delete(name);
  }

  /** Call after adding content, so new anchors get their marks and keyboard access. */
  protected refreshAnchors(): void {
    for (const [anchorId, flagId] of this.anchorToFlag) {
      const element = this.findAnchor(anchorId);
      if (!element) {
        continue;
      }
      // Keyboard users reach anchors with Tab while inspecting.
      if (this.inspecting) {
        element.tabIndex = 0;
      } else if (!(element instanceof HTMLButtonElement)) {
        element.removeAttribute("tabindex");
      }
      for (const mark of this.marks.get(flagId) ?? []) {
        element.classList.add(`flag-${mark}`);
      }
    }
  }

  // ---------------------------------------------------------- ScenarioOverlay

  show(): void {
    this.root.hidden = false;
    window.addEventListener("keydown", this.onKeyDown);
  }

  hide(): void {
    this.root.hidden = true;
    window.removeEventListener("keydown", this.onKeyDown);
  }

  dispose(): void {
    this.hide();
    this.root.remove();
  }

  setOptions(prompt: string | undefined, options: PresentedOption[]): void {
    // Unbind every control, then bind the ones named by the new options.
    this.controlActions.clear();
    this.listedOptions = [];
    this.optionsArea.replaceChildren();

    for (const option of options) {
      if (option.control) {
        this.controlActions.set(option.control, option.choose);
      } else {
        this.listedOptions.push(option);
      }
    }
    this.syncControls();

    if (this.listedOptions.length === 0) {
      return;
    }
    if (prompt) {
      this.optionsArea.append(el("p", "choice-prompt", prompt));
    }
    const list = el("div", "choice-list");
    this.listedOptions.forEach((option, index) => {
      const button = el("button", "choice-button");
      button.type = "button";
      button.append(el("kbd", "", String(index + 1)), el("span", "", option.label));
      button.addEventListener("click", option.choose);
      list.append(button);
    });
    this.optionsArea.append(list);
  }

  setInspectMode(on: boolean): void {
    this.inspecting = on;
    this.root.classList.toggle("is-inspecting", on);
    this.inspectButton.setAttribute("aria-pressed", String(on));
    this.inspectNote.hidden = !on;
    this.refreshAnchors();
  }

  markFlag(flagId: string, mark: FlagMark): void {
    const item = this.flagItems.get(flagId);
    const flag = this.scenario.redFlags.find((entry) => entry.id === flagId);
    if (!item || !flag) {
      return;
    }
    let set = this.marks.get(flagId);
    if (!set) {
      set = new Set();
      this.marks.set(flagId, set);
    }
    set.add(mark);

    // The side list now shows the flag's text.
    item.textContent = flag.text;
    item.classList.add(`is-${mark}`);
    if (mark === "hint" && !set.has("found")) {
      item.prepend(el("span", "scenario-flag-tag", text.scenario.hintTag));
    }
    this.updateFlagsTitle();

    // Highlight the anchor on the device, and bring it into view.
    for (const anchorId of this.flagToAnchors.get(flagId) ?? []) {
      const element = this.findAnchor(anchorId);
      if (element) {
        element.classList.add(`flag-${mark}`);
        if (mark !== "found") {
          element.scrollIntoView({ block: "nearest" });
        }
      }
    }
  }

  clearDebriefMarks(): void {
    for (const [flagId, set] of this.marks) {
      if (!set.delete("debrief")) {
        continue;
      }
      const item = this.flagItems.get(flagId);
      item?.classList.remove("is-debrief");
      // A flag that was neither found nor hinted is hidden again for the retry.
      if (item && set.size === 0) {
        item.textContent = text.scenario.flagHidden;
      }
      for (const anchorId of this.flagToAnchors.get(flagId) ?? []) {
        this.findAnchor(anchorId)?.classList.remove("flag-debrief");
      }
    }
    this.updateFlagsTitle();
  }

  setCanLeave(canLeave: boolean): void {
    this.leaveButton.disabled = !canLeave;
    // Overlays the player can never step away from do not show the button at all.
    const neverLeaves = ["call", "dialogue", "login"].includes(this.scenario.overlay ?? "");
    this.leaveButton.hidden = neverLeaves;
  }

  // ------------------------------------------------------------------ private

  private findAnchor(anchorId: string): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`#${CSS.escape(anchorId)}`);
  }

  private updateFlagsTitle(): void {
    const found = [...this.marks.values()].filter((set) => set.has("found")).length;
    this.flagsTitle.textContent = fill(this.flagsTitleTemplate, {
      n: found,
      total: this.scenario.redFlags.length,
    });
  }

  /** Number keys 1–9 pick the choice buttons, in order. */
  private handleKey(event: KeyboardEvent): void {
    const typing = event.target instanceof HTMLInputElement;
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    const option = match ? this.listedOptions[Number(match[1]) - 1] : undefined;
    if (option && !event.repeat && !typing) {
      option.choose();
    }
  }
}
