/**
 * webglError.ts — full-page messages shown INSTEAD of the game:
 *
 *   - the browser cannot start WebGL (CLAUDE.md Section 8.9),
 *   - the device is a phone or tablet with no mouse or keyboard (Section 13: mobile is
 *     out of scope), so the participant is asked to use a laptop or desktop.
 */
import text from "../data/text.json";

/** A centred panel with a heading and a few paragraphs. */
export function showMessagePanel(uiRoot: HTMLElement, title: string, paragraphs: string[]): void {
  const panel = document.createElement("section");
  panel.className = "panel message-panel";
  panel.setAttribute("role", "alert");

  const heading = document.createElement("h1");
  heading.textContent = title;
  panel.append(heading);

  for (const paragraph of paragraphs) {
    const body = document.createElement("p");
    body.textContent = paragraph;
    panel.append(body);
  }
  uiRoot.append(panel);
}

export function showWebGLError(uiRoot: HTMLElement): void {
  showMessagePanel(uiRoot, text.webglError.title, [text.webglError.body]);
}

export function showUseLaptop(uiRoot: HTMLElement): void {
  showMessagePanel(uiRoot, text.useLaptop.title, text.useLaptop.paragraphs);
}
