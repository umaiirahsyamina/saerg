/**
 * leaderboard.js — the rules of the public leaderboard (shown on the game's THANKS screen).
 *
 *   - A player joins by choosing a NICKNAME. Their real name is never shown.
 *     Players who do not join are not on the board.
 *   - The score is NOT sent by the browser. It is read from the session's own
 *     `game_end` event already stored here, so nobody can post a fake score.
 *   - Only the first full playthrough counts (replays and "quit" are left out).
 *   - Ranking: most XP first; equal XP → least time used (more time left) first.
 *   - Anyone can read the board: nicknames, XP and time only. No session IDs,
 *     names or other data of other players are ever sent out.
 */

/** 2–20 characters: starts with a letter or digit, then letters, digits, spaces, . _ - */
const NICKNAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,19}$/u;

/** How many players the board shows. */
export const TOP_COUNT = 10;

/** Trims the nickname and turns runs of spaces into one space. */
export function cleanNickname(nickname) {
  return String(nickname).trim().replace(/\s+/g, " ");
}

export function isValidNickname(nickname) {
  return typeof nickname === "string" && NICKNAME.test(cleanNickname(nickname));
}

/**
 * Turns the ranked rows from the database into what the game shows.
 * @param {{ session_id: string, nickname: string, xp: number, time_used: number, rank: number }[]} rows
 *        every ranked player, best first
 * @param {string} [sessionId] the asking player's session, to mark "you"
 */
export function boardFromRows(rows, sessionId) {
  const entry = (row) => ({
    rank: row.rank,
    nickname: row.nickname,
    xp: row.xp,
    timeUsed: row.time_used,
    isYou: Boolean(sessionId) && row.session_id === sessionId,
  });
  const yourRow = sessionId ? rows.find((row) => row.session_id === sessionId) : undefined;
  return {
    top: rows.slice(0, TOP_COUNT).map(entry),
    you: yourRow ? entry(yourRow) : null,
    total: rows.length,
  };
}
