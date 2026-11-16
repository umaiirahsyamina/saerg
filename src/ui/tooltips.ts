/**
 * tooltips.ts — a short guided tour of the HUD at the end of the tutorial
 * (CLAUDE.md Section 8.1: "Tooltips explain the HUD and hints").
 *
 * One card is shown at a time, next to the part of the HUD it explains, and
 * that part gets an amber outline. "Next" moves on; the last card's button
 * finishes the tour.
 */
import { el } from "./dom";

export interface Tooltip {
  /** Which part of the HUD this explains: "status", "breach", "objective" or "hint". */
  target: string;
  title: string;
  body: string;
}

/** CSS selector of the HUD element for each target name. */
const TARGET_SELECTORS: Record<string, string> = {
  status: ".hud-status",
  breach: ".hud-top-right",
  objective: ".hud-objective",
  hint: ".hud-hint",
};

/**
 * Shows the tour.
 * @returns a function that closes it early.
 */
export function showTooltips(
  parent: HTMLElement,
  tooltips: Tooltip[],
  labels: { next: string; last: string },
  onDone: () => void,
): () => void {
  const card = el("section", "panel tooltip-card");
  card.setAttribute("role", "dialog");
  const count = el("span", "tooltip-count");
  const title = el("h2");
  title.tabIndex = -1;
  const body = el("p");
  const button = el("button", "menu-button");
  button.type = "button";
  card.append(count, title, body, button);
  parent.append(card);

  let index = 0;
  let pointed: Element | null = null;

  function clearPointer(): void {
    pointed?.classList.remove("is-pointed");
    pointed = null;
  }

  function show(): void {
    const tooltip = tooltips[index];
    clearPointer();
    pointed = document.querySelector(TARGET_SELECTORS[tooltip.target] ?? "");
    pointed?.classList.add("is-pointed");

    // The card's position is chosen in CSS from the target's name.
    card.dataset.target = tooltip.target;
    count.textContent = `${index + 1} / ${tooltips.length}`;
    title.textContent = tooltip.title;
    body.textContent = tooltip.body;
    button.textContent = index === tooltips.length - 1 ? labels.last : labels.next;
    button.focus();
  }

  function close(): void {
    clearPointer();
    card.remove();
  }

  button.addEventListener("click", () => {
    index += 1;
    if (index >= tooltips.length) {
      close();
      onDone();
    } else {
      show();
    }
  });

  if (tooltips.length === 0) {
    close();
    onDone();
  } else {
    show();
  }
  return close;
}
