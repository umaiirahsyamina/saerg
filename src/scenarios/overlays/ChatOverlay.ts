/**
 * ChatOverlay.ts — Scenario 2: a phone showing a messaging chat with an
 * unknown number (CLAUDE.md Section 8.3).
 *
 * Header:  "+60 11-XXXX XXXX", no profile photo, "Not in your contacts".
 * Body:    chat bubbles. Messages from the scammer arrive one at a time with a
 *          short "typing…" pause; the player's replies appear on the right.
 *
 * Every bubble's DOM id is the message id from scenarios.json, so red flags
 * can be anchored to individual messages.
 */
import { el } from "../../ui/dom";
import type { ChatMessageDef, NodeDef, ScenarioDef, WaitFn } from "../types";
import { BaseOverlay } from "./BaseOverlay";

interface ChatContent {
  contact: string;
  status: string;
  receiptTitle: string;
  typing: string;
}

/** Pause while the other side is "typing", and after each message arrives. */
const TYPING_MS = 900;
const AFTER_MESSAGE_MS = 500;

export class ChatOverlay extends BaseOverlay {
  private readonly content: ChatContent;
  private readonly messages = el("div", "chat-messages");
  private readonly typing = el("div", "chat-bubble chat-them chat-typing");

  constructor(parent: HTMLElement, scenario: ScenarioDef) {
    super(parent, scenario, "device-phone");
    this.content = scenario.content as ChatContent;

    const header = el("header", "chat-header");
    header.id = "chat-header";
    const avatar = el("span", "chat-avatar"); // an empty circle: no profile photo
    avatar.setAttribute("aria-hidden", "true");
    const who = el("div", "chat-who");
    who.append(el("strong", "", this.content.contact), el("span", "", this.content.status));
    header.append(avatar, who);

    // New messages are announced to screen readers as they arrive.
    this.messages.setAttribute("role", "log");
    this.messages.setAttribute("aria-live", "polite");
    this.typing.textContent = this.content.typing;

    this.device.append(header, this.messages);
  }

  async presentNode(node: NodeDef, wait: WaitFn): Promise<void> {
    for (const message of node.messages ?? []) {
      if (message.from === "them") {
        this.messages.append(this.typing);
        this.scrollToEnd();
        await wait(TYPING_MS);
        this.typing.remove();
      }
      this.addBubble(message);
      await wait(AFTER_MESSAGE_MS);
    }
    this.refreshAnchors();
  }

  override playerSaid(text: string): void {
    this.addBubble({ id: "", from: "me", text });
  }

  private addBubble(message: ChatMessageDef): void {
    const bubble = el("div", `chat-bubble chat-${message.from}`);
    if (message.id) {
      bubble.id = message.id;
    }
    if (message.kind === "receipt") {
      // A fake "payment received" slip above the message text.
      const receipt = el("div", "chat-receipt");
      receipt.append(el("span", "", this.content.receiptTitle));
      bubble.append(receipt, el("span", "", message.text));
    } else if (message.kind === "link") {
      // Show the web address as a link. It is not clickable.
      const match = /^(.*?)(\S+\.\S+)$/.exec(message.text);
      if (match) {
        bubble.append(match[1], el("span", "chat-link-text", match[2]));
      } else {
        bubble.textContent = message.text;
      }
    } else {
      bubble.textContent = message.text;
    }
    this.messages.append(bubble);
    this.scrollToEnd();
    this.refreshAnchors();
  }

  private scrollToEnd(): void {
    this.messages.scrollTop = this.messages.scrollHeight;
  }
}
