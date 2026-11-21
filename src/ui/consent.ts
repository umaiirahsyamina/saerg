/**
 * consent.ts — the CONSENT screen (CLAUDE.md Section 8.1):
 * information sheet, a consent checkbox and the participant code field.
 *
 * "I agree" stays disabled until the box is ticked and the code has the right
 * format. Declining shows a thank-you message and ends the session; nothing is
 * recorded. No name or email is ever asked for.
 */
import { isValidParticipantCode } from "../core/Session";
import text from "../data/text.json";
import { el } from "./dom";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

export const createConsentScreen: ScreenBuilder = ({ game, session, unlockAudio }) => {
  const panel = screenPanel(true);
  const copy = text.consent;

  // ------------------------------------------------------ information sheet
  const sheet = el("div", "consent-sheet");
  sheet.tabIndex = 0; // lets keyboard users scroll the text
  for (const paragraph of copy.paragraphs) {
    sheet.append(el("p", "", paragraph));
  }

  // ---------------------------------------------------------------- inputs
  const checkLabel = el("label", "consent-check");
  const checkbox = el("input");
  checkbox.type = "checkbox";
  checkLabel.append(checkbox, el("span", "", copy.checkbox));

  const codeField = el("div", "field");
  const codeLabel = el("label", "field-label", copy.codeLabel);
  const codeInput = el("input", "field-input");
  codeInput.type = "text";
  codeInput.id = "participant-code";
  codeInput.maxLength = 12;
  codeInput.autocomplete = "off";
  codeInput.spellcheck = false;
  codeLabel.htmlFor = codeInput.id;
  const codeHint = el("p", "field-hint", copy.codeHint);
  codeHint.id = "participant-code-hint";
  codeInput.setAttribute("aria-describedby", codeHint.id);
  const codeError = el("p", "field-error", copy.codeError);
  codeError.setAttribute("role", "alert");
  codeError.hidden = true;
  codeField.append(codeLabel, codeInput, codeHint, codeError);

  // --------------------------------------------------------------- buttons
  const agree = menuButton(copy.agree, () => {
    // This click is the moment the browser allows the game to make sound (Section 10).
    unlockAudio();
    // The browser supplies the random session ID (Section 11).
    session.start(codeInput.value, () => crypto.randomUUID());
    game.goTo("TITLE");
  });
  const decline = menuButton(copy.decline, () => {
    // Replace the whole screen with the thank-you message. The session ends here.
    panel.replaceChildren(
      screenHeading(copy.declinedTitle),
      el("p", "screen-text", copy.declinedBody),
    );
  });

  /** Enables "I agree" only when the box is ticked and the code looks right. */
  function validate(): void {
    const codeOk = isValidParticipantCode(codeInput.value);
    agree.disabled = !(checkbox.checked && codeOk);
    // Only complain about the code once something has been typed.
    codeError.hidden = codeOk || codeInput.value.trim() === "";
  }
  checkbox.addEventListener("change", validate);
  codeInput.addEventListener("input", validate);
  validate();

  panel.append(screenHeading(copy.title), sheet, checkLabel, codeField, buttonRow(decline, agree));
  return panel;
};
