/**
 * feedback.ts — the FEEDBACK screen (CLAUDE.md Section 8.8):
 * the 10 SUS items, the MEEGA+ items and 2 open questions, all from survey.json.
 *
 * Every rating statement must be answered before the form can be submitted.
 * The open questions are optional.
 */
import type { SurveyResult } from "../core/Session";
import surveyJson from "../data/survey.json";
import text from "../data/text.json";
import { el, fill } from "./dom";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

interface RatingItem {
  id: string;
  text: string;
}

/** The longest answer accepted for an open question. */
const OPEN_ANSWER_MAX_LENGTH = 1000;

export const createFeedbackScreen: ScreenBuilder = ({ game, session }) => {
  const panel = screenPanel(true);
  const scale = surveyJson.scale;
  const form = el("form", "survey");
  form.noValidate = true; // we show our own message instead of the browser's pop-ups

  /** Ratings chosen so far, by item ID. */
  const ratings = new Map<string, number>();

  /** One statement with a row of radio buttons from 1 to 5. */
  function ratingRow(item: RatingItem, number: number): HTMLElement {
    const fieldset = el("fieldset", "survey-item");
    fieldset.append(el("legend", "", `${number}. ${item.text}`));

    const row = el("div", "survey-scale");
    row.append(el("span", "survey-scale-end", scale.minLabel));
    for (let value = scale.min; value <= scale.max; value++) {
      const label = el("label", "survey-choice");
      const radio = el("input");
      radio.type = "radio";
      radio.name = item.id;
      radio.value = String(value);
      radio.addEventListener("change", () => {
        ratings.set(item.id, value);
        fieldset.classList.remove("is-missing");
      });
      label.append(radio, el("span", "", String(value)));
      row.append(label);
    }
    row.append(el("span", "survey-scale-end", scale.maxLabel));
    fieldset.append(row);
    fieldset.dataset.itemId = item.id;
    return fieldset;
  }

  /** A titled group of rating statements. Numbering continues across groups. */
  let itemNumber = 0;
  function ratingGroup(title: string, items: RatingItem[]): HTMLElement {
    const group = el("div", "survey-group");
    group.append(el("h2", "", title));
    items.forEach((item) => group.append(ratingRow(item, ++itemNumber)));
    return group;
  }

  // ------------------------------------------------------------ open questions
  const openInputs = surveyJson.open.map((question) => {
    const field = el("div", "field");
    const label = el("label", "field-label", `${question.text} (${text.feedback.openOptional})`);
    const input = el("textarea", "field-input");
    input.id = `survey-${question.id}`;
    input.rows = 3;
    input.maxLength = OPEN_ANSWER_MAX_LENGTH;
    label.htmlFor = input.id;
    field.append(label, input);
    return { field, input };
  });

  const error = el("p", "field-error");
  error.setAttribute("role", "alert");
  error.hidden = true;

  const allItems: RatingItem[] = [...surveyJson.sus.items, ...surveyJson.meega.items];

  function submit(): void {
    const missing = allItems.filter((item) => !ratings.has(item.id));
    if (missing.length > 0) {
      // Mark the unanswered statements and scroll to the first one.
      form.querySelectorAll<HTMLElement>(".survey-item").forEach((fieldset) => {
        fieldset.classList.toggle("is-missing", !ratings.has(fieldset.dataset.itemId ?? ""));
      });
      error.textContent = fill(text.feedback.incomplete, { n: missing.length });
      error.hidden = false;
      form.querySelector<HTMLElement>(".is-missing")?.scrollIntoView({ block: "center" });
      return;
    }
    const result: SurveyResult = {
      sus: surveyJson.sus.items.map((item) => ratings.get(item.id) ?? 0),
      meega: surveyJson.meega.items.map((item) => ratings.get(item.id) ?? 0),
      open1: openInputs[0]?.input.value.trim() ?? "",
      open2: openInputs[1]?.input.value.trim() ?? "",
    };
    session.survey = result;
    game.goTo("THANKS");
  }

  form.append(
    ratingGroup(surveyJson.sus.title, surveyJson.sus.items),
    ratingGroup(surveyJson.meega.title, surveyJson.meega.items),
    ...openInputs.map((open) => open.field),
    error,
    buttonRow(menuButton(text.common.submit, submit)),
  );
  // Pressing Enter in a field must not reload the page.
  form.addEventListener("submit", (event) => event.preventDefault());

  panel.append(screenHeading(surveyJson.title), el("p", "screen-text", surveyJson.intro), form);
  return panel;
};
