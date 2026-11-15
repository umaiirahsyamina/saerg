/**
 * title.ts — the TITLE screen and its "How to play" page (CLAUDE.md Section 8.1).
 *
 * "How to play" is a one-page overlay inside the same screen: goal, the three
 * outcomes, timer, Breach Meter and hints. Back returns to the title.
 */
import text from "../data/text.json";
import { el } from "./dom";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

export const createTitleScreen: ScreenBuilder = ({ game }) => {
  const panel = screenPanel();

  function showTitle(): void {
    const heading = screenHeading(text.title.title);
    heading.classList.add("title-name");
    panel.replaceChildren(
      el("p", "screen-eyebrow", text.title.eyebrow),
      heading,
      el("p", "screen-text", text.title.tagline),
      buttonRow(
        menuButton(text.title.howToPlay, showHowToPlay),
        menuButton(text.title.start, () => game.goTo("PRE_QUIZ")),
      ),
    );
    heading.focus();
  }

  function showHowToPlay(): void {
    const heading = screenHeading(text.howToPlay.title);
    const list = el("dl", "how-list");
    for (const section of text.howToPlay.sections) {
      list.append(el("dt", "", section.heading), el("dd", "", section.body));
    }
    panel.replaceChildren(heading, list, buttonRow(menuButton(text.common.back, showTitle)));
    heading.focus();
  }

  showTitle();
  return panel;
};
