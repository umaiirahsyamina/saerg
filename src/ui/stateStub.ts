/**
 * stateStub.ts — TEMPORARY stand-in for the screens that arrive in Milestone 3
 * (consent, title, quizzes, ending, feedback, thanks).
 *
 * For states that have no real screen yet it shows the state name, the result
 * (once the game has ended) and a Continue button, so the whole flow and the
 * ending rules can already be checked.
 */
import type { Game } from "../core/Game";
import { formatTime } from "../core/Timer";
import text from "../data/text.json";
import { el } from "./dom";

export interface StateStub {
  /** Call whenever the game state changes. */
  refresh(): void;
}

/** What "Continue" does in each stubbed state. States not listed have no button. */
const NEXT_STEP: Partial<Record<string, (game: Game) => void>> = {
  CONSENT: (game) => game.goTo("TITLE"),
  TITLE: (game) => game.goTo("PRE_QUIZ"),
  PRE_QUIZ: (game) => game.goTo("INTRO"),
  ENDING: (game) => game.continueAfterEnding(),
  POST_QUIZ: (game) => game.goTo("FEEDBACK"),
  FEEDBACK: (game) => game.goTo("THANKS"),
  THANKS: (game) => game.replay(),
};

export function createStateStub(uiRoot: HTMLElement, game: Game): StateStub {
  const panel = el("section", "panel message-panel state-stub");
  panel.hidden = true;
  const heading = el("h1");
  const note = el("p", "", "This screen arrives in Milestone 3.");
  const result = el("pre", "state-stub-result");
  const continueButton = el("button", "menu-button", "Continue");
  continueButton.type = "button";
  panel.append(heading, note, result, continueButton);
  uiRoot.append(panel);

  continueButton.addEventListener("click", () => NEXT_STEP[game.state]?.(game));

  return {
    refresh(): void {
      // The 3D states have a real view, so the stub hides itself.
      panel.hidden = game.isPlayable || game.state === "FAILED" || game.state === "BOOT";
      heading.textContent = game.state;
      continueButton.hidden = !(game.state in NEXT_STEP);
      continueButton.textContent = game.state === "THANKS" ? "Play again" : "Continue";

      const ended = game.result;
      const showResult = ended !== null && (game.state === "ENDING" || game.state === "THANKS");
      result.hidden = !showResult;
      if (ended && showResult) {
        result.textContent = [
          `Ending:    ${text.endings[ended.ending]}` +
            (ended.failReason ? ` (${ended.failReason})` : ""),
          `Time used: ${formatTime(ended.timeUsed)}   left: ${formatTime(ended.timeLeft)}`,
          `XP:        ${ended.xp}`,
          `Breaches:  ${ended.breaches}` +
            (ended.breachedScenarios.length ? ` (${ended.breachedScenarios.join(", ")})` : ""),
          `Reached:   ${ended.scenariosReached} / ${game.scenarios.length} scenarios`,
          `Badges:    ${ended.badges.length ? ended.badges.join(", ") : "none"}`,
        ].join("\n");
      }
    },
  };
}
