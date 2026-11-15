/**
 * Quiz.ts — the quiz engine used for both the pre-quiz (Form A) and the
 * post-quiz (Form B). Pure logic: it knows nothing about the page.
 *
 * It walks through the items one at a time, records every answer and counts
 * the score. Whether the score is SHOWN is the screen's decision (the pre-quiz
 * never shows it; the post-quiz shows it only after submitting).
 */

/** One multiple-choice question from quiz.json. */
export interface QuizItem {
  id: string;
  /** Which attack type the item tests, e.g. "phishing". */
  attack: string;
  question: string;
  options: string[];
  /** Position of the correct option, counting from 0. */
  answer: number;
}

/** One form (A or B) from quiz.json. */
export interface QuizForm {
  title: string;
  intro: string;
  items: QuizItem[];
}

/** What the participant chose for one item. Stored for the research data. */
export interface QuizAnswer {
  itemId: string;
  attack: string;
  /** Position of the chosen option, counting from 0. */
  selected: number;
  correct: boolean;
}

/** The finished quiz. */
export interface QuizResult {
  form: string;
  score: number;
  total: number;
  answers: QuizAnswer[];
}

export class QuizRun {
  private readonly answers: QuizAnswer[] = [];

  constructor(
    /** "A" or "B". */
    readonly formId: string,
    private readonly items: QuizItem[],
  ) {}

  get total(): number {
    return this.items.length;
  }

  /** How many items have been answered so far. */
  get answered(): number {
    return this.answers.length;
  }

  get isComplete(): boolean {
    return this.answers.length >= this.items.length;
  }

  /** The item to show now, or null when the quiz is finished. */
  get current(): QuizItem | null {
    return this.items[this.answers.length] ?? null;
  }

  /** Records the answer to the current item and moves to the next one. */
  answer(selected: number): void {
    const item = this.current;
    if (!item) {
      throw new Error("The quiz is already complete");
    }
    if (!Number.isInteger(selected) || selected < 0 || selected >= item.options.length) {
      throw new Error(`Option ${selected} does not exist for item ${item.id}`);
    }
    this.answers.push({
      itemId: item.id,
      attack: item.attack,
      selected,
      correct: selected === item.answer,
    });
  }

  /** The final result. Only available once every item has been answered. */
  result(): QuizResult {
    if (!this.isComplete) {
      throw new Error("The quiz is not complete yet");
    }
    return {
      form: this.formId,
      score: this.answers.filter((answer) => answer.correct).length,
      total: this.items.length,
      answers: [...this.answers],
    };
  }
}
