/**
 * DialogueOverlay.ts — Scenario 5: the conversation with the courier at the
 * server-room door (CLAUDE.md Section 8.6).
 *
 * Unlike the email or phone, this is not a "device". It is a low panel at the
 * bottom of the screen, so the courier stays visible in the 3D office above it.
 * It shows what the player notices about him, what has been said, and the
 * reply options.
 */
import { el } from "../../ui/dom";
import type { NodeDef, ScenarioDef } from "../types";
import { BaseOverlay } from "./BaseOverlay";
import { ConversationPanel, type ConversationContent } from "./ConversationPanel";

export class DialogueOverlay extends BaseOverlay {
  private readonly conversation: ConversationPanel;

  constructor(parent: HTMLElement, scenario: ScenarioDef) {
    super(parent, scenario, "device-dialogue");
    this.root.classList.add("is-dialogue");
    const content = scenario.content as ConversationContent & { title: string };
    this.conversation = new ConversationPanel(content);
    this.device.append(el("h2", "dialogue-title", content.title), this.conversation.element);
  }

  presentNode(_node: NodeDef): Promise<void> {
    this.refreshAnchors();
    return Promise.resolve();
  }

  override lineSpoken(voiceId: string): void {
    this.conversation.addVoiceLine(voiceId);
    this.refreshAnchors();
  }

  override playerSaid(text: string): void {
    this.conversation.addPlayerLine(text);
  }
}
