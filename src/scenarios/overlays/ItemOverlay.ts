/**
 * ItemOverlay.ts — Scenario 4: the close-up of the USB drive the player found
 * (CLAUDE.md Section 8.5).
 *
 * Views:
 *   label    the drive with its label "Gaji & Bonus 2026 – SULIT", the player's
 *            thought, and what is known about it (owner, where, when)
 *   dropbox  the same card at the IT drop box, with the "Report found device" choice
 *
 * The label and the three facts are the anchors of this scenario's red flags.
 * Between these two views the player walks around the office carrying the
 * drive; the overlay is hidden during that time.
 */
import { el } from "../../ui/dom";
import type { NodeDef, ScenarioDef } from "../types";
import { BaseOverlay } from "./BaseOverlay";

interface ItemContent {
  title: string;
  label: string;
  thought: string;
  facts: { id: string; label: string; value: string }[];
  dropboxTitle: string;
  dropboxText: string;
}

export class ItemOverlay extends BaseOverlay {
  private readonly heading = el("h2", "item-title");
  private readonly note = el("p", "item-note");

  constructor(parent: HTMLElement, scenario: ScenarioDef) {
    super(parent, scenario, "device-card");
    const content = scenario.content as ItemContent;
    this.content = content;

    // A simple drawing of the drive: a metal plug and a yellow body with the label on it.
    const drive = el("div", "item-drive");
    drive.setAttribute("role", "img");
    drive.setAttribute("aria-label", `${content.title}: ${content.label}`);
    const label = el("span", "item-label", content.label);
    label.id = "item-label";
    const body = el("span", "item-drive-body");
    body.append(label);
    drive.append(el("span", "item-drive-plug"), body);

    const facts = el("dl", "item-facts");
    for (const fact of content.facts) {
      const row = el("div");
      row.id = fact.id;
      row.append(el("dt", "", fact.label), el("dd", "", fact.value));
      facts.append(row);
    }

    this.device.append(this.heading, drive, this.note, facts);
  }

  private readonly content: ItemContent;

  presentNode(node: NodeDef): Promise<void> {
    const atDropBox = node.view === "dropbox";
    this.heading.textContent = atDropBox ? this.content.dropboxTitle : this.content.title;
    this.note.textContent = atDropBox ? this.content.dropboxText : this.content.thought;
    // The player's thought is shown in italics; the drop box notice is plain.
    this.note.classList.toggle("is-thought", !atDropBox);
    this.refreshAnchors();
    return Promise.resolve();
  }
}
