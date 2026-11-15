/**
 * messagePanel.ts — a simple dialog with a title, a message and one button.
 * Milestone 3 uses it as the stand-in for consequence sequences.
 */
import { el } from "./dom";

export interface MessageRequest {
  title: string;
  body: string;
  /** Extra CSS class for the panel, e.g. "is-danger". */
  className?: string;
  buttonLabel: string;
}

/**
 * Shows the dialog.
 * @returns a function that closes it without pressing the button.
 */
export function showMessage(
  parent: HTMLElement,
  request: MessageRequest,
  onContinue: () => void,
): () => void {
  const backdrop = el("div", "overlay-backdrop");
  const panel = el("section", `panel message-dialog ${request.className ?? ""}`.trim());
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-modal", "true");

  const heading = el("h2", "", request.title);
  const button = el("button", "menu-button", request.buttonLabel);
  button.type = "button";
  panel.append(heading, el("p", "", request.body), button);
  backdrop.append(panel);

  let closed = false;
  function close(): void {
    if (!closed) {
      closed = true;
      backdrop.remove();
    }
  }
  button.addEventListener("click", () => {
    close();
    onContinue();
  });

  parent.append(backdrop);
  button.focus();
  return close;
}
