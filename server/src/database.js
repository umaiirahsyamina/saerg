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
 * No IP address, browser fingerprint or name is ever stored (CLAUDE.md Section 11).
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

  return {
    insertMany,
    allEvents: () => allEvents.all(),
    count: () => db.prepare("SELECT COUNT(*) AS n FROM events").get().n,
    close: () => db.close(),
  };
}
