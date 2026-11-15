/**
 * choicePanel.ts — the panel of decision buttons at the bottom of the screen.
 *
 * Every scenario uses it: a prompt (optionally with the speaker's name) and a
 * list of options. All buttons look IDENTICAL, so the style never gives away
 * the safe answer (CLAUDE.md Section 5), and they are shown in the order given.
 *
 * The number keys 1–9 choose an option, as well as clicking or Tab + Enter.
 */
import { el } from "./dom";

export interface ChoiceOption {
  id: string;
  label: string;
}

export interface ChoiceRequest {
  /** Optional speaker name shown in amber above the prompt. */
  speaker?: string;
  prompt: string;
  /** Optional small note under the prompt. */
  note?: string;
  options: ChoiceOption[];
}

/**
 * Shows the panel.
 * @param onChoose called once with the chosen option's id; the panel then closes itself.
 * @returns a function that closes the panel without choosing.
 */
export function showChoices(
  parent: HTMLElement,
  request: ChoiceRequest,
  onChoose: (optionId: string) => void,
): () => void {
  const panel = el("section", "panel choice-panel");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", request.prompt);
  // The panel itself takes focus (not the first button) so no option starts pre-selected.
  panel.tabIndex = -1;

  if (request.speaker) {
    panel.append(el("div", "choice-speaker", request.speaker));
  }
  panel.append(el("p", "choice-prompt", request.prompt));
  if (request.note) {
    panel.append(el("p", "screen-note", request.note));
  }

  let closed = false;
  function close(): void {
    if (!closed) {
      closed = true;
      window.removeEventListener("keydown", onKey);
      panel.remove();
    }
  }
  function choose(optionId: string): void {
    if (!closed) {
      close();
      onChoose(optionId);
    }
  }

  const list = el("div", "choice-list");
  request.options.forEach((option, index) => {
    const button = el("button", "choice-button");
    button.type = "button";
    button.append(el("kbd", "", String(index + 1)), el("span", "", option.label));
    button.addEventListener("click", () => choose(option.id));
    list.append(button);
  });
  panel.append(list);

  function onKey(event: KeyboardEvent): void {
    // "Digit1" … "Digit9" on the top row, "Numpad1" … on the number pad.
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    const option = match ? request.options[Number(match[1]) - 1] : undefined;
    if (option && !event.repeat) {
      choose(option.id);
    }
  }
  window.addEventListener("keydown", onKey);

  parent.append(panel);
  panel.focus();
  return close;
}
