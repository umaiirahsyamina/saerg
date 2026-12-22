/**
 * exitKeypad.ts — the last step of each day:
 *
 *   Day 1: the keypad by the office exit door.
 *   Day 2: the keypad by the pantry door (changed Dec 2026; it used to be the laptop).
 *
 *   1. the player enters the 3-digit code (the earned digits are on the HUD),
 *   2. a wrong code shakes the field and can be retried,
 *   3. the correct code starts the exit sequence.
 *
 * The `login` option still supports typing the code on a laptop (the password
 * types itself in as masked dots first), in case a day's exitObjectId in
 * scenarios.json is set back to the laptop of its last scenario.
 *
 * The digits can be entered with the on-screen buttons or the keyboard
 * (0–9, Backspace, Enter).
 */
import text from "../data/text.json";
import { el, fill } from "./dom";

export interface ExitKeypadOptions {
  /** Number of digits in the code (3). */
  length: number;
  /**
   * true: a laptop login screen (username, then the password types itself in).
   * false: a plain door keypad that is ready at once.
   */
  login: boolean;
  /** Checks a code. Returns true if it was correct (the game then moves on). */
  submit: (code: string) => boolean;
  /** Called when the player clicks "Step away". */
  onLeave: () => void;
}

const PASSWORD_DOTS = 10;
const DOT_INTERVAL_MS = 110;
const SHAKE_MS = 500;

/**
 * Shows the keypad.
 * @returns a function that closes it.
 */
export function showExitKeypad(parent: HTMLElement, options: ExitKeypadOptions): () => void {
  const backdrop = el("div", "overlay-backdrop");
  const panel = el("section", "panel keypad");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "keypad-title");
  backdrop.append(panel);

  const copy = text.keypad;
  const heading = el("h2", "", options.login ? copy.title : copy.doorTitle);
  heading.id = "keypad-title";
  heading.tabIndex = -1;

  // ------------------------------------------------------------ login rows
  const row = (label: string, value: HTMLElement): HTMLElement => {
    const element = el("div", "login-field");
    element.append(el("span", "login-label", label), value);
    return element;
  };
  const password = el("span", "login-value keypad-password");
  const status = el(
    "p",
    "keypad-status",
    options.login ? copy.loggingIn : fill(copy.doorReady, { n: options.length }),
  );
  status.setAttribute("role", "status");

  // ------------------------------------------------------------ code display
  const display = el("div", "keypad-display");
  display.setAttribute("aria-label", copy.codeLabel);
  const slots = Array.from({ length: options.length }, () => el("span", "hud-code-slot"));
  display.append(...slots);

  // ----------------------------------------------------------------- keypad
  const keys = el("div", "keypad-keys");
  const keyButtons: HTMLButtonElement[] = [];
  const addKey = (label: string, action: () => void, wide = false): void => {
    const button = el("button", wide ? "keypad-key is-wide" : "keypad-key", label);
    button.type = "button";
    button.disabled = true; // enabled once the password has "typed" itself
    button.addEventListener("click", action);
    keyButtons.push(button);
    keys.append(button);
  };

  let code = "";
  let ready = false;
  let closed = false;

  function render(): void {
    slots.forEach((slot, index) => {
      slot.textContent = code[index] ?? "–";
      slot.classList.toggle("is-earned", index < code.length);
    });
  }
  function press(digit: string): void {
    if (ready && code.length < options.length) {
      code += digit;
      render();
    }
  }
  function backspace(): void {
    code = code.slice(0, -1);
    render();
  }
  function clear(): void {
    code = "";
    render();
  }
  function enter(): void {
    if (!ready || code.length < options.length) {
      return;
    }
    if (!options.submit(code)) {
      // Wrong code: shake, explain, and let the player try again.
      status.textContent = copy.wrong;
      status.classList.add("is-error");
      display.classList.add("is-shaking");
      window.setTimeout(() => display.classList.remove("is-shaking"), SHAKE_MS);
      clear();
    }
  }

  for (const digit of ["1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    addKey(digit, () => press(digit));
  }
  addKey(copy.clear, clear);
  addKey("0", () => press("0"));
  addKey(copy.backspace, backspace);
  addKey(copy.enter, enter, true);

  const leave = el("button", "menu-button", copy.leave);
  leave.type = "button";
  leave.addEventListener("click", () => options.onLeave());

  const username = el("span", "login-value", copy.username);
  if (options.login) {
    panel.append(heading, row(copy.usernameLabel, username), row(copy.passwordLabel, password));
  } else {
    panel.append(heading);
  }
  panel.append(status, display, keys, leave);
  render();

  function unlockKeys(): void {
    ready = true;
    keyButtons.forEach((button) => (button.disabled = false));
    keyButtons[0]?.focus();
  }

  // ------------------------------------------- the password types itself in
  let dots = 0;
  const typing = options.login
    ? window.setInterval(() => {
        dots += 1;
        password.textContent = "•".repeat(dots);
        if (dots >= PASSWORD_DOTS) {
          window.clearInterval(typing);
          status.textContent = fill(copy.loggedIn, { n: options.length });
          unlockKeys();
        }
      }, DOT_INTERVAL_MS)
    : 0;
  if (!options.login) {
    unlockKeys();
  }

  // --------------------------------------------------------------- keyboard
  function onKey(event: KeyboardEvent): void {
    if (/^[0-9]$/.test(event.key)) {
      press(event.key);
    } else if (event.key === "Backspace") {
      backspace();
    } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      // (Enter on a focused button already clicks that button.)
      enter();
    }
  }
  window.addEventListener("keydown", onKey);

  parent.append(backdrop);
  heading.focus();

  return () => {
    if (!closed) {
      closed = true;
      window.clearInterval(typing);
      window.removeEventListener("keydown", onKey);
      backdrop.remove();
    }
  };
}
