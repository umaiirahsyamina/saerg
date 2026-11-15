/**
 * subtitles.ts — turns a voice line's text into subtitle cards (CLAUDE.md Section 10):
 *
 *   - a card holds at most 2 lines of about 42 characters (84 characters),
 *   - longer text is split at sentence breaks,
 *   - each card is shown for the audio's length, at least 2 seconds.
 *
 * Until the audio is connected in Milestone 6, the length of a card is
 * estimated from its number of words.
 *
 * Pure logic, unit-tested.
 */

/** About 42 characters per line. */
export const SUBTITLE_LINE_LENGTH = 42;
/** Two lines per card. */
export const SUBTITLE_CARD_LENGTH = SUBTITLE_LINE_LENGTH * 2;

const MIN_CARD_SECONDS = 2;
/** A comfortable speaking pace: about 2.6 words per second. */
const SECONDS_PER_WORD = 0.38;

/** Splits text into sentences, keeping the punctuation with each one. */
function sentences(text: string): string[] {
  return (text.match(/[^.!?]+[.!?]*\s*/g) ?? [text])
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/** Breaks one over-long sentence at commas, or failing that at spaces. */
function breakLongSentence(sentence: string, maxLength: number): string[] {
  const pieces: string[] = [];
  let rest = sentence;
  while (rest.length > maxLength) {
    const window = rest.slice(0, maxLength + 1);
    const comma = window.lastIndexOf(", ");
    const space = window.lastIndexOf(" ");
    // Prefer a comma that is not too early in the card; otherwise the last space.
    const cut = comma > maxLength / 2 ? comma + 1 : space > 0 ? space : maxLength;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest !== "") {
    pieces.push(rest);
  }
  return pieces;
}

/** Splits a subtitle into cards of at most `maxLength` characters. */
export function splitSubtitle(text: string, maxLength = SUBTITLE_CARD_LENGTH): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) {
    return clean === "" ? [] : [clean];
  }
  const cards: string[] = [];
  let current = "";
  for (const sentence of sentences(clean).flatMap((s) => breakLongSentence(s, maxLength))) {
    const joined = current === "" ? sentence : `${current} ${sentence}`;
    if (joined.length <= maxLength) {
      current = joined;
    } else {
      cards.push(current);
      current = sentence;
    }
  }
  if (current !== "") {
    cards.push(current);
  }
  return cards;
}

/** Estimated time to speak a card, in seconds (never less than 2). */
export function estimateSeconds(card: string): number {
  const words = card.split(/\s+/).filter((word) => word !== "").length;
  return Math.max(MIN_CARD_SECONDS, words * SECONDS_PER_WORD);
}
