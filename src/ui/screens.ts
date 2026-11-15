/**
 * screens.ts — shows the right full-page screen for the current game state.
 *
 *   CONSENT → consent     TITLE → title        PRE_QUIZ → quiz (Form A)
 *   INTRO → intro (stand-in until Milestone 5)
 *   ENDING → ending       POST_QUIZ → quiz (Form B)
 *   FEEDBACK → feedback   THANKS → thanks
 *
 * States with no entry (TUTORIAL, LOCKDOWN, ...) show the 3D office instead.
 * A screen is built fresh each time its state is entered and thrown away when
 * the state changes, so no screen has to "reset" itself.
 */
import type { GameStateName } from "../core/GameState";
import text from "../data/text.json";
import voiceJson from "../data/voice.json";
import { createConsentScreen } from "./consent";
import { el } from "./dom";
import { createEndingScreen } from "./ending";
import { createFeedbackScreen } from "./feedback";
import { createPostQuizScreen, createPreQuizScreen } from "./quiz";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
  type ScreenContext,
} from "./screenParts";
import { createThanksScreen } from "./thanks";
import { createTitleScreen } from "./title";

const voiceLines = voiceJson.lines as Record<string, { speaker: string; subtitle: string }>;

/**
 * TEMPORARY stand-in for the INTRO cutscene built in Milestone 5.
 * It shows the same story as text: Aina's three lines, then the lockdown announcement.
 */
const createIntroStandIn: ScreenBuilder = ({ game }) => {
  const panel = screenPanel();
  const line = (speaker: string, words: string): HTMLElement => {
    const paragraph = el("p", "intro-line");
    paragraph.append(el("strong", "", speaker), el("span", "", words));
    return paragraph;
  };
  panel.append(
    screenHeading(text.intro.time1),
    ...["AIN_01", "AIN_02", "AIN_03"].map((id) =>
      line(voiceLines[id].speaker, voiceLines[id].subtitle),
    ),
    el("h2", "screen-title", text.intro.time2),
    line(text.pa.speaker, text.pa.lockdown),
    el("p", "screen-note", text.intro.stubNote),
    buttonRow(menuButton(text.intro.skip, () => game.goTo("TUTORIAL"))),
  );
  return panel;
};

const BUILDERS: Partial<Record<GameStateName, ScreenBuilder>> = {
  CONSENT: createConsentScreen,
  TITLE: createTitleScreen,
  PRE_QUIZ: createPreQuizScreen,
  INTRO: createIntroStandIn,
  ENDING: createEndingScreen,
  POST_QUIZ: createPostQuizScreen,
  FEEDBACK: createFeedbackScreen,
  THANKS: createThanksScreen,
};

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
