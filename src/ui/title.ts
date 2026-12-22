/**
 * title.ts — the TITLE screen and its "How to play" page (CLAUDE.md Section 8.1).
 *
 * The title is a card over the 3D office, which turns slowly behind it
 * (see world/titleView.ts). The card has the game's name, a short story, the
 * steps to escape, the controls, and two buttons: Start security briefing
 * (the main action) and How to play.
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
  const panel = screenPanel(true);
  panel.classList.add("title-card");

  /** The box with the steps on the left and the controls on the right. */
  function infoBox(): HTMLElement {
    const steps = el("div", "title-info-column");
    const stepList = el("ol", "title-steps");
    for (const step of text.title.steps) {
      stepList.append(el("li", "", step));
    }
    steps.append(el("h2", "title-info-heading", text.title.stepsHeading), stepList);

    const controls = el("div", "title-info-column");
    const controlList = el("dl", "title-controls");
    for (const control of text.title.controls) {
      controlList.append(el("dt", "", control.key), el("dd", "", control.action));
    }
    controls.append(el("h2", "title-info-heading", text.title.controlsHeading), controlList);

    const box = el("div", "title-info");
    box.append(steps, controls);
    return box;
  }

  function showTitle(): void {
    panel.classList.add("title-card");
    const top = el("div", "title-top");
    top.append(
      el("p", "screen-eyebrow", text.title.eyebrow),
      el("span", "title-chip", text.title.length),
    );

    const heading = screenHeading(text.title.title);
    heading.classList.add("title-name");

    const start = menuButton(text.title.start, () => game.goTo("PRE_QUIZ"));
    start.classList.add("menu-button-main");
    const howToPlay = menuButton(text.title.howToPlay, showHowToPlay);
    howToPlay.classList.add("menu-button-outline");

    panel.replaceChildren(
      top,
      heading,
      el("p", "title-subtitle", text.title.subtitle),
      el("p", "screen-text", text.title.tagline),
      infoBox(),
      buttonRow(start, howToPlay),
      el("p", "title-next", text.title.next),
    );
    heading.focus();
  }

  function showHowToPlay(): void {
    // The rules page is a plain card, not the title layout.
    panel.classList.remove("title-card");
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
