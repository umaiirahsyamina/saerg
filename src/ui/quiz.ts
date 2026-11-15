/**
 * quiz.ts — the quiz screen, used twice (CLAUDE.md Section 8.1 and 8.8):
 *
 *   PRE_QUIZ   Form A, "HR · First-day security check". No feedback, no score.
 *   POST_QUIZ  Form B, "Incident report", styled as an IT form. The score is
 *              shown only after the last answer is submitted.
 *
 * One question is shown at a time with a progress bar. The questions and the
 * scoring come from the QuizRun engine; this file only draws them.
 */
import { QuizRun, type QuizForm, type QuizResult } from "../core/Quiz";
import quizJson from "../data/quiz.json";
import text from "../data/text.json";
import { el, fill } from "./dom";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

const forms = quizJson.forms as Record<string, QuizForm>;

interface QuizScreenOptions {
  formId: "A" | "B";
  /** Show "You answered X of Y correctly" after submitting. */
  showScore: boolean;
  /** Extra CSS class, used to style the post-quiz as an IT form. */
  className?: string;
  /** Called with the result. Must store it and move the game on. */
  onDone: (result: QuizResult) => void;
}

function createQuizScreen(options: QuizScreenOptions): HTMLElement {
  const form = forms[options.formId];
  const run = new QuizRun(options.formId, form.items);

  const panel = screenPanel(true);
  if (options.className) {
    panel.classList.add(options.className);
  }
  const heading = screenHeading(form.title);
  const body = el("div", "quiz-body");
  panel.append(heading, body);

  /** The opening page: what the quiz is, and a button to begin. */
  function showIntro(): void {
    body.replaceChildren(
      el("p", "screen-text", form.intro),
      buttonRow(menuButton(text.common.continue, showQuestion)),
    );
  }

  /** Draws the current question. */
  function showQuestion(): void {
    const item = run.current;
    if (!item) {
      finish();
      return;
    }
    const number = run.answered + 1;

    const progressLabel = el(
      "p",
      "quiz-progress-label",
      fill(text.quiz.progress, { n: number, total: run.total }),
    );
    const progress = el("progress", "loading-bar quiz-progress");
    progress.max = run.total;
    progress.value = run.answered;
    progress.setAttribute("aria-label", progressLabel.textContent ?? "");

    // A <fieldset> with a <legend> is the accessible way to group radio buttons.
    const fieldset = el("fieldset", "quiz-question");
    const legend = el("legend", "", item.question);
    fieldset.append(legend);

    let selected: number | null = null;
    const isLast = number === run.total;
    const next = menuButton(isLast ? text.common.submit : text.common.next, () => {
      if (selected !== null) {
        run.answer(selected);
        showQuestion();
      }
    });
    next.disabled = true;

    item.options.forEach((optionText, index) => {
      const label = el("label", "quiz-option");
      const radio = el("input");
      radio.type = "radio";
      radio.name = `quiz-${item.id}`;
      radio.value = String(index);
      radio.addEventListener("change", () => {
        selected = index;
        next.disabled = false;
      });
      label.append(radio, el("span", "", optionText));
      fieldset.append(label);
    });

    body.replaceChildren(progressLabel, progress, fieldset, buttonRow(next));
    // Move focus to the first option so the keyboard can be used straight away.
    fieldset.querySelector("input")?.focus();
  }

  /** After the last answer: show the score (post-quiz only), then hand over the result. */
  function finish(): void {
    const result = run.result();
    if (!options.showScore) {
      options.onDone(result);
      return;
    }
    const scoreHeading = el("h2", "quiz-score-title", text.quiz.scoreTitle);
    scoreHeading.tabIndex = -1;
    body.replaceChildren(
      scoreHeading,
      el("p", "quiz-score", fill(text.quiz.score, { score: result.score, total: result.total })),
      buttonRow(menuButton(text.common.continue, () => options.onDone(result))),
    );
    scoreHeading.focus();
  }

  showIntro();
  return panel;
}

/** PRE_QUIZ: Form A. The answers are stored; the participant sees no score. */
export const createPreQuizScreen: ScreenBuilder = ({ game, session }) =>
  createQuizScreen({
    formId: "A",
    showScore: false,
    onDone: (result) => {
      session.preQuiz = result;
      game.goTo("INTRO");
    },
  });

/** POST_QUIZ: Form B, styled as an IT incident form. The score appears after submitting. */
export const createPostQuizScreen: ScreenBuilder = ({ game, session }) =>
  createQuizScreen({
    formId: "B",
    showScore: true,
    className: "quiz-report",
    onDone: (result) => {
      session.postQuiz = result;
      game.goTo("FEEDBACK");
    },
  });
