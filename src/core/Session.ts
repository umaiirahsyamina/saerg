/**
 * Session.ts — the research data of one participant's visit:
 * the participant's name, quiz results and survey answers.
 *
 * Privacy (CLAUDE.md Section 11): the participant's name (typed on the consent
 * screen) and a random session ID are kept. No email, ever. The name is stored
 * in the field still called `participantCode`, so the analytics events and the
 * server database keep their original shape.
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
 * A participant's name: 2 to 40 characters, starting with a letter. After that:
 * letters (any language), digits, spaces and . ' ’ - / (for names such as
 * "Nur Aina binti Ahmad", "Muthu a/l Raju" or "Siti 'Ain"). This is a FORMAT check
 * only. The same rule is used by the server (server/src/events.js).
 */
const PARTICIPANT_NAME_PATTERN = /^\p{L}[\p{L}\p{M}\d .'’/-]{1,39}$/u;

/** Trims the name and turns runs of spaces into one space. */
export function cleanParticipantName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function isValidParticipantName(name: string): boolean {
  return PARTICIPANT_NAME_PATTERN.test(cleanParticipantName(name));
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
  start(participantName: string, newId: () => string): void {
    if (!isValidParticipantName(participantName)) {
      throw new Error("Invalid participant name");
    }
    // Kept as typed (no capitals forced), only tidied.
    this.participantCode = cleanParticipantName(participantName);
    this.sessionId = newId();
  }
}
