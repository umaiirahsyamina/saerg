/**
 * database.js — stores events in a single SQLite file (better-sqlite3).
 *
 * One table, one row per event:
 *
 *   event_id         TEXT  unique: the same event sent twice is stored once
 *   session_id       TEXT
 *   participant_code TEXT
 *   event            TEXT  e.g. "choice_made"
 *   ts               TEXT  when it happened in the game (ISO date-time)
 *   is_replay        INTEGER 0 or 1
 *   data             TEXT  the event's own fields as JSON
 *   received_at      TEXT  when the server stored it
 *
 * The participant's name (typed on the consent screen) is in participant_code.
 * No IP address or browser fingerprint is ever stored (CLAUDE.md Section 11).
 *
 * A second table, `nicknames`, holds the nicknames of players who joined the
 * leaderboard (one per session). Scores are read from their game_end events.
 */
import Database from "better-sqlite3";

/** Fields kept in their own columns; everything else goes into `data`. */
const COLUMN_FIELDS = new Set([
  "eventId",
  "event",
  "sessionId",
  "participantCode",
  "ts",
  "isReplay",
]);

/**
 * Opens (or creates) the database.
 * @param {string} path a file path, or ":memory:" for a temporary database (tests).
 */
export function openDatabase(path) {
  const db = new Database(path);
  // WAL mode lets the export read while new events are being written.
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      event_id         TEXT PRIMARY KEY,
      session_id       TEXT NOT NULL,
      participant_code TEXT NOT NULL,
      event            TEXT NOT NULL,
      ts               TEXT NOT NULL,
      is_replay        INTEGER NOT NULL,
      data             TEXT NOT NULL,
      received_at      TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_by_session ON events (session_id, ts);
    CREATE TABLE IF NOT EXISTS nicknames (
      session_id TEXT PRIMARY KEY,
      nickname   TEXT NOT NULL,
      joined_at  TEXT NOT NULL
    );
  `);

  // "OR IGNORE" skips an event whose event_id is already stored (a resend).
  const insert = db.prepare(`
    INSERT OR IGNORE INTO events
      (event_id, session_id, participant_code, event, ts, is_replay, data, received_at)
    VALUES
      (@eventId, @sessionId, @participantCode, @event, @ts, @isReplay, @data, @receivedAt)
  `);

  /** Stores a list of already-validated events in one transaction. Returns how many were new. */
  const insertMany = db.transaction((events) => {
    const receivedAt = new Date().toISOString();
    let added = 0;
    for (const event of events) {
      const data = {};
      for (const [key, value] of Object.entries(event)) {
        if (!COLUMN_FIELDS.has(key)) data[key] = value;
      }
      const result = insert.run({
        eventId: event.eventId,
        sessionId: event.sessionId,
        participantCode: event.participantCode,
        event: event.event,
        ts: event.ts,
        isReplay: event.isReplay ? 1 : 0,
        data: JSON.stringify(data),
        receivedAt,
      });
      added += result.changes;
    }
    return added;
  });

  /**
   * All events, oldest first, each with `session_complete`: true when that
   * session reached the end of the study (the feedback form was submitted).
   * A session without it was abandoned: the tab was closed, or the player quit.
   */
  const allEvents = db.prepare(`
    SELECT e.*,
           EXISTS (SELECT 1 FROM events s
                   WHERE s.session_id = e.session_id AND s.event = 'survey_submit')
             AS session_complete
    FROM events e
    ORDER BY e.session_id, e.ts, e.received_at
  `);

  // ------------------------------------------------------------ leaderboard
  /** The first full playthrough of a session: not a replay, not quit. */
  const FIRST_GAME = `
    SELECT session_id,
           json_extract(data, '$.xp')       AS xp,
           json_extract(data, '$.timeUsed') AS time_used,
           ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY ts) AS nth
    FROM events
    WHERE event = 'game_end' AND is_replay = 0 AND json_extract(data, '$.ending') <> 'quit'
  `;

  const hasFinishedGame = db.prepare(
    `SELECT EXISTS (SELECT 1 FROM (${FIRST_GAME}) WHERE session_id = ?) AS finished`,
  );

  // Joining again with another nickname simply replaces the old one.
  const upsertNickname = db.prepare(`
    INSERT INTO nicknames (session_id, nickname, joined_at) VALUES (?, ?, ?)
    ON CONFLICT (session_id) DO UPDATE SET nickname = excluded.nickname
  `);

  /** Every player on the board, best first. RANK() gives equal scores the same place. */
  const rankedPlayers = db.prepare(`
    SELECT g.session_id, n.nickname, g.xp, g.time_used,
           RANK() OVER (ORDER BY g.xp DESC, g.time_used ASC) AS rank
    FROM (${FIRST_GAME}) g
    JOIN nicknames n ON n.session_id = g.session_id
    WHERE g.nth = 1
    ORDER BY rank, n.joined_at
  `);

  return {
    insertMany,
    /**
     * Puts a session on the leaderboard under a nickname.
     * @returns false if the session has no finished game yet (nothing to rank).
     */
    setNickname: (sessionId, nickname) => {
      if (!hasFinishedGame.get(sessionId).finished) return false;
      upsertNickname.run(sessionId, nickname, new Date().toISOString());
      return true;
    },
    rankedPlayers: () => rankedPlayers.all(),
    allEvents: () => allEvents.all(),
    count: () => db.prepare("SELECT COUNT(*) AS n FROM events").get().n,
    close: () => db.close(),
  };
}
