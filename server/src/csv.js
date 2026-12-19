/**
 * csv.js — turns the stored events into a CSV file (one row per event) that
 * opens directly in Excel, SPSS or R.
 *
 * Besides the fixed columns, the most useful fields are copied into columns of
 * their own (scenario_id, option_id, outcome, ...), so most analyses need no
 * JSON at all. The full event is always in the last column, `data`.
 */

/** Fields copied out of `data` into their own columns, in this order. */
const EXTRA_COLUMNS = [
  ["scenario_id", "scenarioId"],
  ["node_id", "nodeId"],
  ["option_id", "optionId"],
  ["outcome", "outcome"],
  ["attempt", "attempt"],
  ["seconds_since_scenario_start", "secondsSinceScenarioStart"],
  ["flag_id", "flagId"],
  ["channel", "channel"],
  ["breach_count", "breachCount"],
  ["time_left", "timeLeft"],
  ["score", "score"],
  ["day", "day"],
  ["ending", "ending"],
  ["time_used", "timeUsed"],
  ["xp", "xp"],
  ["breaches", "breaches"],
];

const HEADER = [
  "event_id",
  "session_id",
  "participant_code",
  "event",
  "ts",
  "is_replay",
  "session_complete",
  ...EXTRA_COLUMNS.map(([column]) => column),
  "data",
  "received_at",
];

/**
 * Makes a value safe for a CSV cell: quotes it when needed, doubles inner
 * quotes, and stops spreadsheet programs from treating text that starts with
 * = + - @ as a formula (a known way to smuggle commands into a spreadsheet).
 */
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Builds the whole CSV text from database rows. */
export function eventsToCsv(rows) {
  const lines = [HEADER.join(",")];
  for (const row of rows) {
    const data = JSON.parse(row.data);
    const cells = [
      row.event_id,
      row.session_id,
      row.participant_code,
      row.event,
      row.ts,
      row.is_replay ? "true" : "false",
      row.session_complete ? "true" : "false",
      ...EXTRA_COLUMNS.map(([, field]) => data[field]),
      row.data,
      row.received_at,
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  // Windows line endings, and a final newline, are what Excel expects.
  return lines.join("\r\n") + "\r\n";
}
