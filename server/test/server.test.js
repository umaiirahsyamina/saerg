/**
 * Tests for the analytics server. Run with:  npm test   (inside the server folder)
 *
 * Each test starts the real Express app on a free port, with a temporary
 * in-memory database, and talks to it with fetch, like the game does.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createApp } from "../src/app.js";
import { csvCell, eventsToCsv } from "../src/csv.js";
import { openDatabase } from "../src/database.js";
import { validateEvent } from "../src/events.js";

const TOKEN = "test-admin-token-1234";
const GAME_ORIGIN = "https://student.github.io";

/** A valid event; `overrides` change or add fields. */
let counter = 0;
function makeEvent(event, fields = {}, overrides = {}) {
  counter += 1;
  return {
    eventId: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    event,
    sessionId: "11111111-2222-4333-8444-555555555555",
    participantCode: "P001",
    ts: new Date(Date.UTC(2026, 10, 21, 9, 0, counter)).toISOString(),
    isReplay: false,
    ...fields,
    ...overrides,
  };
}

const choice = (overrides = {}) =>
  makeEvent(
    "choice_made",
    {
      scenarioId: "phishing",
      nodeId: "email",
      optionId: "report",
      outcome: "safe",
      secondsSinceScenarioStart: 42,
      attempt: 1,
    },
    overrides,
  );

// ------------------------------------------------------------ validation
describe("validateEvent", () => {
  it("accepts a complete event", () => {
    assert.equal(validateEvent(choice()), null);
  });

  it("accepts an optional field being left out", () => {
    const event = choice();
    delete event.outcome;
    assert.equal(validateEvent(event), null);
  });

  it("refuses unknown events, missing fields, wrong types and extra fields", () => {
    assert.match(validateEvent(makeEvent("hack_attempt")), /unknown event/);
    const missing = choice();
    delete missing.nodeId;
    assert.match(validateEvent(missing), /nodeId/);
    assert.match(validateEvent(choice({ attempt: "1" })), /attempt/);
    assert.match(validateEvent(choice({ email: "a@b.com" })), /unexpected field "email"/);
  });

  it("refuses bad common fields", () => {
    assert.match(validateEvent(choice({ participantCode: "a@b.com" })), /participantCode/);
    assert.equal(validateEvent(choice({ participantCode: "Alice Tan" })), null);
    assert.match(validateEvent(choice({ sessionId: "x" })), /sessionId/);
    assert.match(validateEvent(choice({ ts: "yesterday" })), /ts/);
    assert.match(validateEvent(choice({ isReplay: "no" })), /isReplay/);
    assert.match(validateEvent(null), /not an object/);
  });

  it("refuses text that is far too long", () => {
    const survey = makeEvent("survey_submit", {
      sus: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      meega: [3],
      open1: "x".repeat(5000),
      open2: "",
    });
    assert.match(validateEvent(survey), /too long/);
  });
});

// ------------------------------------------------------------------- CSV
describe("CSV", () => {
  it("quotes commas, quotes and line breaks", () => {
    assert.equal(csvCell('He said "hi", then left'), '"He said ""hi"", then left"');
    assert.equal(csvCell("two\nlines"), '"two\nlines"');
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(42), "42");
  });

  it("stops spreadsheet formulas from running", () => {
    assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell("-12"), "-12"); // a real negative number is left alone
  });

  it("writes one header and one row per event", () => {
    const db = openDatabase(":memory:");
    db.insertMany([choice(), choice()]);
    const lines = eventsToCsv(db.allEvents()).trimEnd().split("\r\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[0].startsWith("event_id,session_id,participant_code,event,ts,is_replay"));
    db.close();
  });
});

// ------------------------------------------------------------------ HTTP
describe("analytics API", () => {
  let server;
  let base;
  let db;

  before(async () => {
    db = openDatabase(":memory:");
    const app = createApp({ db, allowedOrigins: [GAME_ORIGIN], adminToken: TOKEN });
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    server.close();
    db.close();
  });

  const post = (body, headers = {}) =>
    fetch(`${base}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("GET /api/health says the server is up", async () => {
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  });

  it("stores valid events and ignores a resent one", async () => {
    const event = choice();
    const first = await post({ events: [event] });
    assert.deepEqual(await first.json(), { received: 1, stored: 1, duplicates: 0, rejected: [] });
    const again = await post({ events: [event] });
    assert.deepEqual(await again.json(), { received: 1, stored: 0, duplicates: 1, rejected: [] });
  });

  it("stores the good events of a batch and reports the bad ones", async () => {
    const response = await post({ events: [choice(), { event: "nonsense" }, choice()] });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.stored, 2);
    assert.equal(result.rejected.length, 1);
    assert.equal(result.rejected[0].index, 1);
  });

  it("accepts the plain-text body the page-closing beacon sends", async () => {
    const response = await fetch(`${base}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ events: [choice()] }),
    });
    assert.equal((await response.json()).stored, 1);
  });

  it("refuses a body that is not a batch of events", async () => {
    assert.equal((await post("not json at all", { "Content-Type": "text/plain" })).status, 400);
    assert.equal((await post({ something: "else" })).status, 400);
    const tooMany = Array.from({ length: 201 }, () => choice());
    assert.equal((await post({ events: tooMany })).status, 413);
  });

  it("allows the game's origin and localhost, and nobody else", async () => {
    const ask = (origin) =>
      fetch(`${base}/api/events`, {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
      });
    const game = await ask(GAME_ORIGIN);
    assert.equal(game.status, 204);
    assert.equal(game.headers.get("access-control-allow-origin"), GAME_ORIGIN);
    assert.equal((await ask("http://localhost:5173")).status, 204);
    const other = await ask("https://evil.example");
    assert.equal(other.status, 403);
    assert.equal(other.headers.get("access-control-allow-origin"), null);
  });

  it("protects the CSV export with the admin token", async () => {
    assert.equal((await fetch(`${base}/api/export.csv`)).status, 401);
    assert.equal(
      (await fetch(`${base}/api/export.csv`, { headers: { Authorization: "Bearer wrong" } }))
        .status,
      401,
    );
    const withHeader = await fetch(`${base}/api/export.csv`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(withHeader.status, 200);
    assert.match(withHeader.headers.get("content-type"), /text\/csv/);
    const withQuery = await fetch(`${base}/api/export.csv?token=${TOKEN}`);
    assert.equal(withQuery.status, 200);
  });

  it("exports one row per event, and marks whether each session finished the study", async () => {
    const finished = { sessionId: "aaaaaaaa-0000-4000-8000-000000000001", participantCode: "P010" };
    const abandoned = {
      sessionId: "bbbbbbbb-0000-4000-8000-000000000002",
      participantCode: "P011",
    };
    await post({
      events: [
        makeEvent("scenario_start", { scenarioId: "phishing", timeLeft: 1200 }, finished),
        makeEvent(
          "survey_submit",
          { sus: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], meega: [5], open1: "The calls", open2: "" },
          finished,
        ),
        makeEvent("scenario_start", { scenarioId: "phishing", timeLeft: 1200 }, abandoned),
      ],
    });
    const response = await fetch(`${base}/api/export.csv`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    // Read raw bytes: decoding as text would silently drop the byte-order mark.
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 byte-order mark for Excel");
    const csv = new TextDecoder().decode(bytes.slice(3));
    const rows = csv.trimEnd().split("\r\n");
    const header = rows[0].split(",");
    const completeColumn = header.indexOf("session_complete");
    const scenarioColumn = header.indexOf("scenario_id");
    const finishedRows = rows.filter((row) => row.includes(finished.sessionId));
    const abandonedRows = rows.filter((row) => row.includes(abandoned.sessionId));
    assert.equal(finishedRows.length, 2);
    assert.ok(finishedRows.every((row) => row.split(",")[completeColumn] === "true"));
    assert.equal(abandonedRows[0].split(",")[completeColumn], "false");
    assert.equal(abandonedRows[0].split(",")[scenarioColumn], "phishing");
  });

  it("turns the export off when no admin token is set", async () => {
    const app = createApp({ db, allowedOrigins: [], adminToken: "" });
    const other = await new Promise((resolve) => {
      const listener = app.listen(0, () => resolve(listener));
    });
    const response = await fetch(`http://127.0.0.1:${other.address().port}/api/export.csv`);
    assert.equal(response.status, 503);
    other.close();
  });

  it("answers unknown paths with 404", async () => {
    assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
  });
});

// ------------------------------------------------------------ leaderboard
describe("leaderboard", () => {
  let db;
  let server;
  let base;

  before(async () => {
    db = openDatabase(":memory:");
    const app = createApp({ db, allowedOrigins: [GAME_ORIGIN], adminToken: TOKEN });
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    server.close();
    db.close();
  });

  const session = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
  /** Stores a game_end event for a session, as the game would send it. */
  const finishGame = (n, { xp, timeUsed, ending = "escaped", isReplay = false }) =>
    fetch(`${base}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        events: [
          makeEvent(
            "game_end",
            { ending, timeUsed, xp, badges: [], breaches: 0 },
            { sessionId: session(n), participantCode: "Real Name", isReplay },
          ),
        ],
      }),
    });
  const join = (n, nickname) =>
    fetch(`${base}/api/leaderboard`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: session(n), nickname }),
    });
  const board = async (n) =>
    (await fetch(`${base}/api/leaderboard${n ? `?sessionId=${session(n)}` : ""}`)).json();

  it("is empty at first", async () => {
    assert.deepEqual(await board(), { top: [], you: null, total: 0 });
  });

  it("refuses to join before the game is finished, or with a bad nickname", async () => {
    assert.equal((await join(1, "Ace")).status, 409);
    await finishGame(1, { xp: 500, timeUsed: 700 });
    assert.equal((await join(1, "A")).status, 400);
    assert.equal((await join(1, "<script>")).status, 400);
    assert.equal((await join(1, "a".repeat(21))).status, 400);
  });

  it("ranks by XP, then by least time used, and marks you", async () => {
    await finishGame(2, { xp: 600, timeUsed: 900 });
    await finishGame(3, { xp: 500, timeUsed: 500 });
    await finishGame(4, { xp: 300, timeUsed: 100 });
    assert.equal((await join(1, "  Ace   Pilot ")).status, 200);
    await join(2, "Top");
    await join(3, "Quick");
    const result = await (await join(4, "Last")).json();

    assert.deepEqual(
      result.top.map((entry) => [entry.rank, entry.nickname, entry.xp, entry.timeUsed]),
      [
        [1, "Top", 600, 900],
        [2, "Quick", 500, 500],
        [3, "Ace Pilot", 500, 700],
        [4, "Last", 300, 100],
      ],
    );
    assert.equal(result.total, 4);
    assert.deepEqual(result.you, {
      rank: 4,
      nickname: "Last",
      xp: 300,
      timeUsed: 100,
      isYou: true,
    });
  });

  it("never sends out names or session IDs", async () => {
    const text = JSON.stringify(await board(2));
    assert.doesNotMatch(text, /Real Name/);
    assert.doesNotMatch(text, /cccccccc/);
  });

  it("counts only the first full game: replays and quits are left out", async () => {
    await finishGame(2, { xp: 0, timeUsed: 1, isReplay: true });
    await finishGame(5, { xp: 600, timeUsed: 1, ending: "quit" });
    assert.equal((await join(5, "Quitter")).status, 409);
    const result = await board(2);
    assert.equal(result.you.xp, 600);
    assert.equal(result.total, 4);
  });

  it("lets a player change their nickname", async () => {
    await join(4, "Renamed");
    const result = await board(4);
    assert.equal(result.you.nickname, "Renamed");
    assert.equal(result.total, 4);
  });
});
