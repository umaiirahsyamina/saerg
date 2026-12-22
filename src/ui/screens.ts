/**
 * screens.ts — shows the right full-page screen for the current game state.
 *
 *   CONSENT → consent     TITLE → title        PRE_QUIZ → quiz (Form A)
 *   DAY_BREAK → "Day 1 complete"
 *   ENDING → ending       POST_QUIZ → quiz (Form B)
 *   FEEDBACK → feedback   THANKS → thanks
 *
 * States with no entry (TUTORIAL, LOCKDOWN, ...) show the 3D office instead.
 * A screen is built fresh each time its state is entered and thrown away when
 * the state changes, so no screen has to "reset" itself.
 */
import type { GameStateName } from "../core/GameState";
import { createConsentScreen } from "./consent";
import { createDayBreakScreen } from "./dayBreak";
import { el } from "./dom";
import { createEndingScreen } from "./ending";
import { createFeedbackScreen } from "./feedback";
import { createPostQuizScreen, createPreQuizScreen } from "./quiz";
import type { ScreenBuilder, ScreenContext } from "./screenParts";
import { createThanksScreen } from "./thanks";
import { createTitleScreen } from "./title";

const BUILDERS: Partial<Record<GameStateName, ScreenBuilder>> = {
  CONSENT: createConsentScreen,
  TITLE: createTitleScreen,
  PRE_QUIZ: createPreQuizScreen,
  DAY_BREAK: createDayBreakScreen,
  ENDING: createEndingScreen,
  POST_QUIZ: createPostQuizScreen,
  FEEDBACK: createFeedbackScreen,
  THANKS: createThanksScreen,
};

/** Screens drawn as a card over the 3D office instead of a plain background. */
const OVER_THE_SCENE: ReadonlySet<GameStateName> = new Set<GameStateName>(["TITLE"]);

export interface ScreenManager {
  /** Show the screen for a state, or hide the screen layer if the state has none. */
  show(state: GameStateName): void;
  /** True while a full-page screen covers the 3D view. */
  readonly isOpen: boolean;
}

export function createScreenManager(uiRoot: HTMLElement, context: ScreenContext): ScreenManager {
  // The layer covers the whole window and scrolls if a screen is taller than it.
  const layer = el("div", "screen-layer");
  layer.hidden = true;
  uiRoot.append(layer);

  return {
    get isOpen(): boolean {
      return !layer.hidden;
    },
    show(state: GameStateName): void {
      const build = BUILDERS[state];
      layer.replaceChildren();
      layer.hidden = !build;
      layer.classList.toggle("screen-layer-scene", OVER_THE_SCENE.has(state));
      if (!build) {
        return;
      }
      const screen = build(context);
      layer.append(screen);
      layer.scrollTop = 0;
      // Put keyboard focus on the new screen's heading so screen readers announce it.
      screen.querySelector<HTMLElement>(".screen-title")?.focus();
    },
  };
}
