/**
 * webglError.ts — shown instead of the game when the browser cannot start WebGL
 * (CLAUDE.md Section 8.9).
 */
import text from "../data/text.json";

export function showWebGLError(uiRoot: HTMLElement): void {
  const panel = document.createElement("section");
  panel.className = "panel message-panel";
  panel.setAttribute("role", "alert");

  const heading = document.createElement("h1");
  heading.textContent = text.webglError.title;

  const body = document.createElement("p");
  body.textContent = text.webglError.body;

  panel.append(heading, body);
  uiRoot.append(panel);
}
