/**
 * events.js — the analytics events the game is allowed to send (CLAUDE.md Section 11),
 * and a function that checks each one before it is stored.
 *
 * Every event has these common fields:
 *   eventId         random ID made by the browser; a resent event is stored only once
 *   event           the event name, e.g. "choice_made"
 *   sessionId       random ID for one visit (crypto.randomUUID)
 *   participantCode the participant's name, typed on the consent screen (2–40 characters,
 *                   starting with a letter; letters, digits, spaces and . ' ’ - /)
 *   ts              when it happened (ISO date-time text)
 *   isReplay        true after "Play again"
 *
 * plus the fields listed for its name below. Anything else is refused, so the
 * database can only ever hold the data described in the study's ethics form.
 */

/** Required fields of each event and their types. "?" marks an optional field. */
export const EVENT_FIELDS = {
  session_start: { participantCode: "string", userAgent: "string", timestamp: "string" },
  prequiz_submit: { score: "number", answers: "array" },
  scenario_start: { scenarioId: "string", timeLeft: "number" },
  redflag_found: { scenarioId: "string", flagId: "string" },
  hint_used: { scenarioId: "string", flagId: "string" },
  choice_made: {
    scenarioId: "string",
    nodeId: "string",
    optionId: "string",
    "outcome?": "string",
    secondsSinceScenarioStart: "number",
    attempt: "number",
  },
  reported: { scenarioId: "string", channel: "string" },
  breach: { scenarioId: "string", breachCount: "number" },
  day_end: {
    day: "number",
    ending: "string",
    timeUsed: "number",
    xp: "number",
    breaches: "number",
  },
  game_end: {
    ending: "string",
    timeUsed: "number",
    xp: "number",
    badges: "array",
    breaches: "number",
  },
  postquiz_submit: { score: "number", answers: "array" },
  survey_submit: { sus: "array", meega: "array", open1: "string", open2: "string" },
  replay_start: { replayNumber: "number" },
};

/** The fields every event carries, in addition to its own. */
const COMMON_FIELDS = ["eventId", "event", "sessionId", "participantCode", "ts", "isReplay"];

/** The same rule as isValidParticipantName in src/core/Session.ts. */
const PARTICIPANT_CODE = /^\p{L}[\p{L}\p{M}\d .'’/-]{1,39}$/u;
/** Session and event IDs: letters, digits and hyphens (a UUID is 36 characters). */
const ID = /^[A-Za-z0-9-]{8,64}$/;
/** Longest text accepted in any single field (the open survey answers are the longest). */
const MAX_TEXT = 2000;

function typeOf(value) {
  return Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
}

/**
 * Checks one event.
 * @returns null if it is valid, otherwise a short reason in plain words.
 */
export function validateEvent(event) {
  if (typeOf(event) !== "object") return "not an object";

  const fields = EVENT_FIELDS[event.event];
  if (!fields) return `unknown event "${String(event.event).slice(0, 40)}"`;

  if (typeof event.eventId !== "string" || !ID.test(event.eventId)) return "bad eventId";
  if (typeof event.sessionId !== "string" || !ID.test(event.sessionId)) return "bad sessionId";
  if (typeof event.participantCode !== "string" || !PARTICIPANT_CODE.test(event.participantCode))
    return "bad participantCode";
  if (typeof event.ts !== "string" || Number.isNaN(Date.parse(event.ts))) return "bad ts";
  if (typeof event.isReplay !== "boolean") return "bad isReplay";

  const allowed = new Set(COMMON_FIELDS);
  for (const [key, type] of Object.entries(fields)) {
    const optional = key.endsWith("?");
    const name = optional ? key.slice(0, -1) : key;
    allowed.add(name);
    const value = event[name];
    if (value === undefined && optional) continue;
    if (typeOf(value) !== type) return `field "${name}" should be a ${type}`;
    if (type === "number" && !Number.isFinite(value)) return `field "${name}" is not a number`;
  }

  for (const [key, value] of Object.entries(event)) {
    if (!allowed.has(key)) return `unexpected field "${key.slice(0, 40)}"`;
    // A cheap size check that also covers text inside arrays (quiz answers, badges).
    if (JSON.stringify(value).length > MAX_TEXT * 4) return `field "${key}" is too long`;
    if (typeof value === "string" && value.length > MAX_TEXT) return `field "${key}" is too long`;
  }
  return null;
}
