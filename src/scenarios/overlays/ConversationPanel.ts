/**
 * ConversationPanel.ts — a small panel used by the two face-to-face scenarios
 * (the courier and Daniel). It shows:
 *
 *   - "What you notice": things the player can see, e.g. "No staff badge on him",
 *   - everything said so far, line by line.
 *
 * Both kinds of entry get a DOM id (from scenarios.json, or "line-" + the voice
 * ID), so red flags can be anchored to them and found in inspect mode.
 */
import { getVoiceLine } from "../../audio/VoicePlayer";
import { el } from "../../ui/dom";

export interface ConversationContent {
  observationsTitle: string;
  observations: { id: string; text: string }[];
  /** Label for the player's own lines. */
  you: string;
}

export class ConversationPanel {
  readonly element = el("div", "conversation");
  private readonly lines = el("ol", "call-transcript conversation-lines");

  constructor(private readonly content: ConversationContent) {
    const notice = el("div", "conversation-notice");
    const list = el("ul", "conversation-observations");
    for (const observation of content.observations) {
      const item = el("li", "", observation.text);
      item.id = observation.id;
      list.append(item);
    }
    notice.append(el("h3", "", content.observationsTitle), list);

    this.lines.setAttribute("role", "log");
    this.element.append(notice, this.lines);
  }

  /** Adds a spoken line from voice.json. */
  addVoiceLine(voiceId: string): void {
    const line = getVoiceLine(voiceId);
    if (line) {
      this.add(line.speaker, line.subtitle, `line-${voiceId}`, "call-line");
    }
  }

  /** Adds something the player said or did. */
  addPlayerLine(text: string): void {
    this.add(this.content.you, text, "", "call-line call-line-me");
  }

  private add(speaker: string, words: string, id: string, className: string): void {
    const item = el("li", className);
    if (id) {
      item.id = id;
    }
    item.append(el("strong", "", speaker), el("span", "", words));
    this.lines.append(item);
    this.lines.scrollTop = this.lines.scrollHeight;
  }
}
