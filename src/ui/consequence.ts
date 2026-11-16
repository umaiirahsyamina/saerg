/**
 * consequence.ts — the sequence shown after an unsafe choice (CLAUDE.md
 * Section 6: "Unsafe → consequence sequence → Breach Meter +1 → −60 s → debrief").
 *
 * The steps from scenarios.json appear one by one, then the closing message
 * and a Continue button. The `kind` picks the look:
 *
 *   glitch   the panel jitters like a broken screen        (phishing: account takeover)
 *   balance  a large amount counts down with each step     (smishing: deposits)
 *   flow     boxes linked by arrows light up in turn       (vishing: money moved away)
 *   ransom   a large status line changes with each step    (baiting: ransomware)
 *   cctv     time-stamped lines on a grainy "recording"    (tailgating, shoulder surfing)
 */
import text from "../data/text.json";
import type { Closer, ConsequenceDef, WaitFn } from "../scenarios/types";
import { el } from "./dom";

/** Pause before the first step and between steps. */
const STEP_MS = 1400;

export function showConsequence(
  parent: HTMLElement,
  consequence: ConsequenceDef,
  wait: WaitFn,
  onDone: () => void,
): Closer {
  const backdrop = el("div", "overlay-backdrop consequence-backdrop");
  const panel = el("section", `panel consequence is-${consequence.kind}`);
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "consequence-title");

  const heading = el("h2", "", consequence.title);
  heading.id = "consequence-title";
  heading.tabIndex = -1;

  // "balance" and "ransom" show the latest value in large figures.
  const hasFigure = consequence.kind === "balance" || consequence.kind === "ransom";
  const figure = el("p", "consequence-figure");
  figure.hidden = !hasFigure;

  // Steps are announced to screen readers as they appear.
  const steps = el("ol", "consequence-steps");
  steps.setAttribute("aria-live", "polite");

  const message = el("p", "consequence-message", consequence.message);
  message.hidden = true;
  const button = el("button", "menu-button", text.common.continue);
  button.type = "button";
  button.hidden = true;

  panel.append(heading, figure, steps, message, button);
  backdrop.append(panel);
  parent.append(backdrop);
  heading.focus();

  let closed = false;
  function close(): void {
    closed = true;
    backdrop.remove();
  }
  button.addEventListener("click", () => {
    close();
    onDone();
  });

  /** Reveals the steps one by one, then the message and the button. */
  async function play(): Promise<void> {
    for (const step of consequence.steps) {
      await wait(STEP_MS);
      if (closed) {
        return;
      }
      const item = el("li");
      if (step.value && !hasFigure) {
        item.append(el("strong", "consequence-value", step.value));
      }
      item.append(el("span", "", step.text));
      steps.append(item);
      if (step.value && hasFigure) {
        figure.textContent = step.value;
      }
    }
    await wait(STEP_MS);
    if (closed) {
      return;
    }
    message.hidden = false;
    button.hidden = false;
    button.focus();
  }
  void play();

  return close;
}
