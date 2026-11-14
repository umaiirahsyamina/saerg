/**
 * crosshair.ts — the small HUD pieces needed for walking around:
 *
 *  - the crosshair in the centre, which becomes a hand over interactable objects,
 *  - the interact prompt beside the object ("E · Pick up USB drive"),
 *  - the "Click to look around" hint shown while the mouse is not captured.
 */
import text from "../data/text.json";
import type { InteractTarget } from "../world/Interactables";

/** A simple pointing-hand icon drawn as SVG (no emoji, per the style guide). */
const HAND_ICON = `
<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
  <path d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10m0 0V8.5a1.5 1.5 0 0 1 3 0V10m0 0v-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.2a5 5 0 0 1-4-2l-3.2-4.4a1.5 1.5 0 0 1 2.3-1.9L9 14.5V11"
        fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

export interface CrosshairUi {
  /** Show or hide the crosshair, prompt and hint together. */
  setVisible(visible: boolean): void;
  /** Show the hand and the prompt for a target, or the plain dot for null. */
  setTarget(target: InteractTarget | null): void;
  /** Show or hide the "Click to look around" hint. */
  setPointerLocked(locked: boolean): void;
  /** Briefly show a message under the crosshair (used to confirm an interaction). */
  flash(message: string): void;
}

export function createCrosshair(uiRoot: HTMLElement): CrosshairUi {
  const crosshair = document.createElement("div");
  crosshair.className = "crosshair";
  crosshair.innerHTML = `<span class="crosshair-dot"></span><span class="crosshair-hand">${HAND_ICON}</span>`;

  const prompt = document.createElement("div");
  prompt.className = "interact-prompt";
  prompt.hidden = true;
  const key = document.createElement("kbd");
  key.textContent = text.world.interactKey;
  const label = document.createElement("span");
  prompt.append(key, label);

  const hint = document.createElement("div");
  hint.className = "panel look-hint";
  const hintTitle = document.createElement("strong");
  hintTitle.textContent = text.world.clickToLook;
  const hintBody = document.createElement("span");
  hintBody.textContent = text.world.clickToLookHint;
  hint.append(hintTitle, hintBody);

  const toast = document.createElement("div");
  toast.className = "interact-toast";
  toast.setAttribute("role", "status");
  toast.hidden = true;
  let toastTimer = 0;

  // One container, so everything can be hidden together outside the 3D states.
  const container = document.createElement("div");
  container.className = "walk-ui";
  container.append(crosshair, prompt, hint, toast);
  uiRoot.append(container);

  return {
    setVisible(visible: boolean): void {
      container.hidden = !visible;
    },
    setTarget(target: InteractTarget | null): void {
      crosshair.classList.toggle("is-hand", target !== null);
      prompt.hidden = target === null;
      if (target) {
        label.textContent = target.prompt;
        // Place the prompt a little to the right of the object's centre.
        prompt.style.left = `${Math.round(target.screenX + 28)}px`;
        prompt.style.top = `${Math.round(target.screenY)}px`;
      }
    },
    setPointerLocked(locked: boolean): void {
      hint.hidden = locked;
    },
    flash(message: string): void {
      toast.textContent = message;
      toast.hidden = false;
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => (toast.hidden = true), 1500);
    },
  };
}
