/**
 * Session.ts — the research data of one participant's visit:
 * participant code, quiz results and survey answers.
 *
 * Privacy (CLAUDE.md Section 11): only the participant code given by the
 * researcher and a random session ID are kept. No name or email, ever.
 *
 * Pure logic. Milestone 7 sends this data to the analytics server.
 */
import type { QuizResult } from "./Quiz";

/** The answers from the FEEDBACK screen. */
export interface SurveyResult {
  /** The 10 SUS ratings, 1 to 5, in item order. */
  sus: number[];
  /** The MEEGA+ ratings, 1 to 5, in item order. */
  meega: number[];
  open1: string;
  open2: string;
}

/**
 * Participant codes are 3 to 12 letters, digits or hyphens, e.g. "P001".
 * This is a FORMAT check only: the game cannot know which codes were handed out.
 */
const PARTICIPANT_CODE_PATTERN = /^[A-Za-z0-9-]{3,12}$/;

export function isValidParticipantCode(code: string): boolean {
  return PARTICIPANT_CODE_PATTERN.test(code.trim());
}

/**
 * The System Usability Scale score, from 0 to 100 (Brooke, 1996).
 *
 * Odd-numbered items are positive statements:  contribution = rating − 1
 * Even-numbered items are negative statements: contribution = 5 − rating
 * The ten contributions (0–4 each) are added and multiplied by 2.5.
 *
 * Returns null unless there are exactly ten ratings from 1 to 5.
 */
export function susScore(ratings: number[]): number | null {
  const valid =
    ratings.length === 10 &&
    ratings.every((rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5);
  if (!valid) {
    return null;
  }
  const sum = ratings.reduce(
    (total, rating, index) => total + (index % 2 === 0 ? rating - 1 : 5 - rating),
    0,
  );
  return sum * 2.5;
}

export class Session {
  /** Random ID for this visit. Empty until consent is given. */
  sessionId = "";
  participantCode = "";
  preQuiz: QuizResult | null = null;
  postQuiz: QuizResult | null = null;
  survey: SurveyResult | null = null;

  get hasConsented(): boolean {
    return this.sessionId !== "";
  }

  /**
   * Called when the participant agrees on the consent screen.
   * @param newId creates the random session ID (the browser's crypto.randomUUID).
   */
  start(participantCode: string, newId: () => string): void {
    if (!isValidParticipantCode(participantCode)) {
      throw new Error("Invalid participant code");
    }
    this.participantCode = participantCode.trim().toUpperCase();
    this.sessionId = newId();
  }
}
