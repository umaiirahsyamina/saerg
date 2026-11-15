/**
 * CallOverlay.ts — Scenario 3: the phone's call screen (CLAUDE.md Section 8.4).
 *
 * Views:
 *   incoming  "Private Number" is ringing (Answer / Decline)
 *   missed    the call was declined; it rings again after 10 seconds
 *   active    on the call: everything said so far is listed as a transcript
 *   dialer    a keypad with 997 already entered, with Call and Cancel
 *
 * Each transcript line's DOM id is "line-" + the voice ID (e.g. "line-RAH_02"),
 * so red flags can be anchored to the exact sentence that gives the scam away.
 */
import { getVoiceLine } from "../../audio/VoicePlayer";
import { el } from "../../ui/dom";
import type { NodeDef, ScenarioDef } from "../types";
import { BaseOverlay } from "./BaseOverlay";

interface CallContent {
  caller: string;
  labels: {
    incoming: string;
    missed: string;
    active: string;
    transcript: string;
    dialerTitle: string;
    dialerHint: string;
    dialerCall: string;
    dialerCancel: string;
    you: string;
  };
  dialerNumber: string;
}

type CallView = "incoming" | "missed" | "active" | "dialer";

export class CallOverlay extends BaseOverlay {
  private readonly content: CallContent;
  private readonly status = el("p", "call-status");
  private readonly ring = el("div", "call-ring");
  private readonly callScreen = el("div", "call-screen");
  private readonly transcript = el("ol", "call-transcript");
  private readonly dialer = el("div", "call-dialer");

  constructor(parent: HTMLElement, scenario: ScenarioDef) {
    super(parent, scenario, "device-phone");
    this.content = scenario.content as CallContent;
    const labels = this.content.labels;

    // ------------------------------------------------------------ call screen
    this.ring.setAttribute("aria-hidden", "true");
    const caller = el("h2", "call-caller", this.content.caller);
    this.transcript.setAttribute("aria-label", labels.transcript);
    this.transcript.setAttribute("role", "log");
    this.callScreen.append(this.ring, caller, this.status, this.transcript);

    // ----------------------------------------------------------------- dialer
    const number = el("output", "call-dialer-number", this.content.dialerNumber);
    const keypad = el("div", "call-keypad");
    keypad.setAttribute("aria-hidden", "true"); // decoration: the number is already entered
    for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"]) {
      keypad.append(el("span", "", key));
    }
    const call = el("button", "call-dial-button", labels.dialerCall);
    call.type = "button";
    const cancel = el("button", "call-cancel-button", labels.dialerCancel);
    cancel.type = "button";
    this.registerControl("dialer-call", call);
    this.registerControl("dialer-cancel", cancel);
    const dialButtons = el("div", "call-dial-buttons");
    dialButtons.append(cancel, call);
    this.dialer.append(
      el("h2", "", labels.dialerTitle),
      number,
      el("p", "call-dialer-hint", labels.dialerHint),
      keypad,
      dialButtons,
    );
    this.dialer.hidden = true;

    this.device.append(this.callScreen, this.dialer);
  }

  presentNode(node: NodeDef): Promise<void> {
    const view = (node.view ?? "active") as CallView;
    const labels = this.content.labels;
    this.dialer.hidden = view !== "dialer";
    this.callScreen.hidden = view === "dialer";
    this.callScreen.dataset.view = view;
    this.status.textContent =
      view === "incoming" ? labels.incoming : view === "missed" ? labels.missed : labels.active;
    // The transcript only makes sense once the call has been answered.
    this.transcript.hidden = view !== "active";
    this.ring.hidden = view !== "incoming";
    this.refreshAnchors();
    return Promise.resolve();
  }

  override lineSpoken(voiceId: string): void {
    const line = getVoiceLine(voiceId);
    if (line) {
      this.addLine(line.speaker, line.subtitle, `line-${voiceId}`, "call-line");
    }
  }

  override playerSaid(text: string): void {
    this.addLine(this.content.labels.you, text, "", "call-line call-line-me");
  }

  private addLine(speaker: string, words: string, id: string, className: string): void {
    const item = el("li", className);
    if (id) {
      item.id = id;
    }
    item.append(el("strong", "", speaker), el("span", "", words));
    this.transcript.append(item);
    this.transcript.scrollTop = this.transcript.scrollHeight;
    this.refreshAnchors();
  }
}
