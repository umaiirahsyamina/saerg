/**
 * hud.ts — the heads-up display (CLAUDE.md Section 6, "HUD"):
 *
 *   top left     lockdown timer, the day's exit code (3 slots), objective card underneath
 *   top right    Breach Meter (3 bars) and XP
 *   bottom right hint button
 *   bottom left  controls strip
 *   top centre   short notices ("Not now...") and PA announcements
 *   Tab          badges / progress panel
 *
 * The HUD never changes the game. Each frame it is handed a "snapshot" of the
 * numbers to show and updates only the parts of the page that changed.
 */
import type { HudSnapshot } from "../core/Game";
import { formatTime } from "../core/Timer";
import text from "../data/text.json";
import { el, fill, setText } from "./dom";

export interface Hud {
  /** Call every frame with the current numbers. */
  render(snapshot: HudSnapshot): void;
  setVisible(visible: boolean): void;
  /** Hide the objective card and controls strip while a scenario overlay covers the middle. */
  setCompact(compact: boolean): void;
  /** Show a short message at the top for a few seconds (3 unless told otherwise). */
  showNotice(message: string, seconds?: number): void;
  /** Show a PA announcement (subtitle style) for a few seconds. */
  showPa(message: string): void;
  /** Make the objective card flash once to draw the eye. */
  flashObjective(): void;
  /** Keep the objective card pulsing until switched off (the idle nudge). */
  setObjectivePulse(on: boolean): void;
  /** Open or close the badges / progress panel. */
  toggleProgress(): void;
  /** Called when the hint button is clicked. */
  onHintClick: () => void;
}

const NOTICE_SECONDS = 3;
const PA_SECONDS = 5;

export function createHud(uiRoot: HTMLElement): Hud {
  const root = el("div", "hud");

  // ---------------------------------------------------------------- top left
  const topLeft = el("div", "hud-top-left");

  const statusPanel = el("div", "hud-panel hud-status");
  const timerBlock = el("div", "hud-block");
  const timerValue = el("div", "hud-timer", "10:00");
  timerValue.setAttribute("role", "timer");
  timerBlock.append(el("div", "hud-label", text.hud.timerLabel), timerValue);

  const codeBlock = el("div", "hud-block");
  const codeSlots = el("div", "hud-code");
  codeSlots.setAttribute("aria-label", text.hud.exitCodeLabel);
  codeBlock.append(el("div", "hud-label", text.hud.exitCodeLabel), codeSlots);
  statusPanel.append(timerBlock, codeBlock);

  const objective = el("div", "hud-panel hud-objective");
  const objectiveTitle = el("div", "hud-label");
  const objectiveText = el("div", "hud-objective-text");
  objective.append(objectiveTitle, objectiveText);

  topLeft.append(statusPanel, objective);

  // --------------------------------------------------------------- top right
  const topRight = el("div", "hud-panel hud-top-right");
  const breachBlock = el("div", "hud-block");
  const breachBars = el("div", "hud-breach");
  breachBlock.append(el("div", "hud-label", text.hud.breachLabel), breachBars);
  const xpBlock = el("div", "hud-block hud-xp-block");
  const xpValue = el("div", "hud-xp", "0");
  xpBlock.append(el("div", "hud-label", text.hud.xpLabel), xpValue);
  topRight.append(breachBlock, xpBlock);

  // ------------------------------------------------------------ bottom strip
  const controls = el("div", "hud-controls", text.hud.controls);

  const hintButton = el("button", "hud-hint");
  hintButton.type = "button";
  const hintKey = el("kbd", "", text.hud.hintKey);
  const hintLabel = el("span");
  hintButton.append(hintKey, hintLabel);

  // --------------------------------------------------- notices and PA banner
  const notice = el("div", "hud-notice");
  notice.setAttribute("role", "status");
  notice.hidden = true;

  const pa = el("div", "hud-pa");
  pa.setAttribute("role", "status");
  const paText = el("span");
  pa.append(el("span", "hud-pa-speaker", text.pa.speaker), paText);
  pa.hidden = true;

  // ------------------------------------------------- badges / progress panel
  const progress = el("section", "panel hud-progress");
  progress.hidden = true;
  const badgeList = el("ul", "hud-badges");
  progress.append(
    el("h2", "", text.hud.progressTitle),
    badgeList,
    el("p", "hud-progress-close", text.hud.progressClose),
  );

  root.append(topLeft, topRight, controls, hintButton, notice, pa, progress);
  uiRoot.append(root);

  // The slots and bars are created once, when their number is first known.
  let slotElements: HTMLElement[] = [];
  let barElements: HTMLElement[] = [];
  let lastBadgeKey = "";
  let noticeTimer = 0;
  let paTimer = 0;

  /** Rebuilds the badge list. Only called when a badge changes, not every frame. */
  function renderBadges(snapshot: HudSnapshot): void {
    badgeList.replaceChildren();
    const addBadge = (name: string, how: string, earned: boolean, note: string): void => {
      const item = el("li", earned ? "hud-badge is-earned" : "hud-badge");
      item.append(el("strong", "", name), el("span", "", how), el("em", "", note));
      badgeList.append(item);
    };
    for (const badge of snapshot.scenarioBadges) {
      addBadge(
        badge.name,
        text.badges.scenarioHow,
        badge.earned,
        badge.earned ? text.hud.badgeEarned : text.hud.badgeLocked,
      );
    }
    // Bonus badges are decided at the exit, so here they are only described.
    for (const bonus of [text.badges.cleanEscape, text.badges.speedEscaper, text.badges.reporter]) {
      addBadge(bonus.name, bonus.how, false, text.hud.bonusBadgeNote);
    }
  }

  const hud: Hud = {
    onHintClick: () => {},

    render(snapshot: HudSnapshot): void {
      // Timer: red and pulsing under 3:00, dimmed while not counting.
      setText(timerValue, formatTime(snapshot.timeLeft));
      timerValue.classList.toggle("is-low", snapshot.timerLow);
      timerValue.classList.toggle("is-stopped", !snapshot.timerRunning);

      // Exit code: one slot per digit, filled green as earned.
      if (slotElements.length !== snapshot.digits.length) {
        slotElements = snapshot.digits.map(() => el("span", "hud-code-slot"));
        codeSlots.replaceChildren(...slotElements);
      }
      snapshot.digits.forEach((digit, index) => {
        setText(slotElements[index], digit === null ? "–" : String(digit));
        slotElements[index].classList.toggle("is-earned", digit !== null);
      });

      // Breach Meter: one bar per slot, filled red per breach.
      if (barElements.length !== snapshot.maxBreaches) {
        barElements = Array.from({ length: snapshot.maxBreaches }, () =>
          el("span", "hud-breach-bar"),
        );
        breachBars.replaceChildren(...barElements);
      }
      barElements.forEach((bar, index) =>
        bar.classList.toggle("is-filled", index < snapshot.breaches),
      );
      // role="img" lets screen readers announce the bars as one picture with this label.
      breachBars.setAttribute("role", "img");
      breachBars.setAttribute(
        "aria-label",
        `${text.hud.breachLabel}: ${snapshot.breaches} of ${snapshot.maxBreaches}`,
      );

      setText(xpValue, String(snapshot.xp));

      // Objective card.
      if (snapshot.state === "LOCKDOWN") {
        setText(
          objectiveTitle,
          fill(text.hud.objective, {
            day: snapshot.day,
            n: snapshot.scenarioNumber,
            total: snapshot.scenarioCount,
          }),
        );
        const exitText =
          snapshot.day === 1 ? text.hud.exitCodeObjective : text.hud.exitCodeObjectiveDay2;
        setText(objectiveText, snapshot.phase === "EXIT_CODE" ? exitText : snapshot.objectiveText);
        objective.hidden = false;
      } else if (snapshot.state === "TUTORIAL") {
        setText(objectiveTitle, text.hud.tutorialObjectiveTitle);
        setText(objectiveText, text.hud.tutorialObjective);
        objective.hidden = false;
      } else {
        objective.hidden = true;
      }

      // Hint button: greyed out when no hint can be used.
      setText(
        hintLabel,
        fill(text.hud.hintButton, { n: snapshot.hintsLeft, cost: snapshot.hintCost }),
      );
      hintButton.disabled = !snapshot.canHint;

      // Badges: rebuild only when something changed.
      const badgeKey = snapshot.scenarioBadges.map((badge) => (badge.earned ? "1" : "0")).join("");
      if (badgeKey !== lastBadgeKey) {
        lastBadgeKey = badgeKey;
        renderBadges(snapshot);
      }
    },

    setVisible(visible: boolean): void {
      root.hidden = !visible;
    },

    setCompact(compact: boolean): void {
      root.classList.toggle("is-compact", compact);
    },

    showNotice(message: string, seconds = NOTICE_SECONDS): void {
      notice.textContent = message;
      notice.hidden = false;
      window.clearTimeout(noticeTimer);
      noticeTimer = window.setTimeout(() => (notice.hidden = true), seconds * 1000);
    },

    showPa(message: string): void {
      paText.textContent = message;
      pa.hidden = false;
      window.clearTimeout(paTimer);
      paTimer = window.setTimeout(() => (pa.hidden = true), PA_SECONDS * 1000);
    },

    flashObjective(): void {
      // Removing and re-adding the class restarts the CSS animation.
      objective.classList.remove("is-flashing");
      void objective.offsetWidth;
      objective.classList.add("is-flashing");
    },

    setObjectivePulse(on: boolean): void {
      objective.classList.toggle("is-nudging", on);
    },

    toggleProgress(): void {
      progress.hidden = !progress.hidden;
    },
  };

  hintButton.addEventListener("click", () => {
    hud.onHintClick();
    // Give the keyboard back to the game instead of leaving focus on the button.
    hintButton.blur();
  });

  return hud;
}
