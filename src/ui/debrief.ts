/**
 * debrief.ts — the debrief shown after every outcome (CLAUDE.md Section 6):
 *
 *   1. the result (Safe / Partly safe / Breach) and what was earned or lost,
 *   2. a tip, when there is one,
 *   3. the red flags, revealed one by one,
 *   4. the one-line lesson (and an optional fact card).
 *
 * The Continue button only becomes available once every red flag has appeared,
 * so the list cannot be skipped by accident. Clicking the list reveals the
 * rest at once for players who read quickly.
 */
import type { Outcome } from "../core/types";
import text from "../data/text.json";
import { el } from "./dom";

export interface DebriefRequest {
  scenarioTitle: string;
  outcome: Outcome;
  /** Lines such as "+100 XP" or "Breach Meter +1 · −60 s". */
  rewards: string[];
  /** Advice shown for partly safe and unsafe results. */
  tip?: string;
  redFlags: string[];
  lesson: string;
  card?: string;
  /** "Continue", or "Try again" after an unsafe choice. */
  buttonLabel: string;
}

/** Time between red flags appearing. */
const REVEAL_INTERVAL_MS = 900;

/**
 * Shows the debrief.
 * @returns a function that closes it early (used if the game ends meanwhile).
 */
export function showDebrief(
  parent: HTMLElement,
  request: DebriefRequest,
  onContinue: () => void,
): () => void {
  const backdrop = el("div", "overlay-backdrop");
  const panel = el("section", "panel debrief");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "debrief-title");
  backdrop.append(panel);

  // ------------------------------------------------------------------ result
  const heading = el("h2", "", `${text.debrief.title} · ${request.scenarioTitle}`);
  heading.id = "debrief-title";
  heading.tabIndex = -1;

  const outcome = el("p", `debrief-outcome is-${request.outcome}`, text.outcomes[request.outcome]);
  const rewards = el("ul", "debrief-rewards");
  request.rewards.forEach((reward) => rewards.append(el("li", "", reward)));
  panel.append(heading, outcome, rewards);

  if (request.tip) {
    panel.append(el("p", "debrief-tip", request.tip));
  }

  // --------------------------------------------------------------- red flags
  const flagTitle = el("h3", "", text.debrief.redFlags);
  const flagList = el("ol", "debrief-flags");
  // "aria-live" makes screen readers read each flag as it appears.
  flagList.setAttribute("aria-live", "polite");
  panel.append(flagTitle, flagList);

  // ------------------------------------------------------------------ lesson
  const lesson = el("div", "debrief-lesson");
  lesson.append(el("h3", "", text.debrief.lesson), el("p", "", request.lesson));
  if (request.card) {
    lesson.append(el("p", "debrief-card", request.card));
  }
  lesson.hidden = true;

  const button = el("button", "menu-button", request.buttonLabel);
  button.type = "button";
  button.disabled = true;
  panel.append(lesson, button);

  // --------------------------------------------------------- one-by-one reveal
  let shown = 0;
  let timer = 0;
  let closed = false;

  function revealNext(): void {
    if (shown < request.redFlags.length) {
      flagList.append(el("li", "", request.redFlags[shown]));
      shown += 1;
    }
    if (shown >= request.redFlags.length) {
      window.clearInterval(timer);
      lesson.hidden = false;
      button.disabled = false;
      button.focus();
    }
  }
  function revealAll(): void {
    while (shown < request.redFlags.length) {
      revealNext();
    }
  }
  timer = window.setInterval(revealNext, REVEAL_INTERVAL_MS);
  revealNext(); // show the first flag straight away
  flagList.addEventListener("click", revealAll);

  function close(): void {
    if (!closed) {
      closed = true;
      window.clearInterval(timer);
      backdrop.remove();
    }
  }
  button.addEventListener("click", () => {
    close();
    onContinue();
  });

  parent.append(backdrop);
  heading.focus();
  return close;
}
