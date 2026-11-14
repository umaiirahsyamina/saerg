/**
 * dom.ts — two tiny helpers shared by the UI modules.
 */

/**
 * Creates an HTML element in one line.
 * @example el("button", "hud-hint", "Hint")
 */
export function el<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className = "",
  textContent = "",
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (textContent) {
    element.textContent = textContent;
  }
  return element;
}

/**
 * Fills the {placeholders} of a text from text.json.
 * @example fill("Objective {n} / {total}", { n: 4, total: 6 }) → "Objective 4 / 6"
 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole,
  );
}

/**
 * Changes an element's text only if it is different.
 * The HUD is refreshed every frame, and touching the page is the slow part,
 * so skipping unchanged text keeps the frame rate up.
 */
export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}
