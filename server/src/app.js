/**
 * app.js — the analytics API (CLAUDE.md Section 11).
 *
 *   POST /api/events      the game sends a batch of events: { "events": [ ... ] }
 *   GET  /api/export.csv  the researcher downloads every event (needs ADMIN_TOKEN)
 *   GET  /api/health      "is the server up?"
 *   GET  /api/leaderboard?sessionId=…   the top players (and "you", if that session is on it)
 *   POST /api/leaderboard { sessionId, nickname }   join the leaderboard after finishing
 *
 * Built as a function that receives its database and settings, so the tests
 * can run it against a temporary in-memory database.
 */
import { timingSafeEqual } from "node:crypto";

import express from "express";

import { eventsToCsv } from "./csv.js";
import { validateEvent } from "./events.js";
import { boardFromRows, cleanNickname, isValidNickname } from "./leaderboard.js";

/** Most events in one request. The game sends one batch every 5 seconds. */
const MAX_BATCH = 200;
/** Largest request body accepted. */
const MAX_BODY = "256kb";

/** An invisible first character that tells Excel the file is UTF-8 text. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** Browsers on the researcher's own computer, on any port (development). */
const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Compares two secrets in constant time, so the time a wrong guess takes
 * gives nothing away about the real token.
 */
function sameSecret(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * @param {object} options
 * @param {ReturnType<import("./database.js").openDatabase>} options.db
 * @param {string[]} options.allowedOrigins web addresses allowed to send events,
 *        e.g. ["https://yourname.github.io"]. Localhost is always allowed.
 * @param {string} [options.adminToken] secret for the CSV export. Empty = export switched off.
 */
export function createApp({ db, allowedOrigins, adminToken }) {
  const app = express();
  const origins = new Set(allowedOrigins.map((origin) => origin.replace(/\/+$/, "")));

  // Express would announce itself in a response header; there is no need to.
  app.disable("x-powered-by");

  // -------------------------------------------------------------------- CORS
  // The game runs on a different web address (GitHub Pages) from this server,
  // so the browser asks first whether it may send data here ("CORS").
  // Only the game's own address and localhost get a "yes".
  app.use((request, response, next) => {
    const origin = request.get("origin");
    if (origin && (origins.has(origin) || LOCALHOST.test(origin))) {
      response.set("Access-Control-Allow-Origin", origin);
      response.set("Vary", "Origin");
      response.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      response.set("Access-Control-Max-Age", "600");
    }
    if (request.method === "OPTIONS") {
      response.sendStatus(origin && response.get("Access-Control-Allow-Origin") ? 204 : 403);
      return;
    }
    next();
  });

  // Normal requests send JSON. The "page closing" beacon sends the same JSON as
  // plain text, because browsers only allow plain text in a beacon.
  app.use(express.json({ limit: MAX_BODY }));
  app.use(express.text({ type: "text/plain", limit: MAX_BODY }));

  // ------------------------------------------------------------------ health
  app.get("/api/health", (_request, response) => {
    response.json({ ok: true });
  });

  // ------------------------------------------------------------------ events
  app.post("/api/events", (request, response) => {
    let body = request.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        response.status(400).json({ error: "The body is not valid JSON." });
        return;
      }
    }
    const events = body?.events;
    if (!Array.isArray(events)) {
      response.status(400).json({ error: 'Expected { "events": [ ... ] }.' });
      return;
    }
    if (events.length > MAX_BATCH) {
      response.status(413).json({ error: `At most ${MAX_BATCH} events per request.` });
      return;
    }

    // Store the valid events; report the invalid ones (they would never become valid,
    // so the game should not keep resending them).
    const valid = [];
    const rejected = [];
    events.forEach((event, index) => {
      const problem = validateEvent(event);
      if (problem) {
        rejected.push({ index, problem });
      } else {
        valid.push(event);
      }
    });
    const stored = db.insertMany(valid);
    if (rejected.length > 0) {
      console.warn(`[analytics] Rejected ${rejected.length} event(s):`, rejected.slice(0, 5));
    }
    response.json({ received: events.length, stored, duplicates: valid.length - stored, rejected });
  });

  // ------------------------------------------------------------- leaderboard
  /** Session IDs are random UUIDs: letters, digits and hyphens. */
  const SESSION_ID = /^[A-Za-z0-9-]{8,64}$/;

  app.get("/api/leaderboard", (request, response) => {
    const sessionId = typeof request.query.sessionId === "string" ? request.query.sessionId : "";
    response.set("Cache-Control", "no-store");
    response.json(boardFromRows(db.rankedPlayers(), SESSION_ID.test(sessionId) ? sessionId : ""));
  });

  app.post("/api/leaderboard", (request, response) => {
    const { sessionId, nickname } = request.body ?? {};
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
      response.status(400).json({ error: "bad sessionId" });
      return;
    }
    if (!isValidNickname(nickname)) {
      response.status(400).json({ error: "bad nickname" });
      return;
    }
    // The score comes from this session's stored game_end event, never from the request.
    if (!db.setNickname(sessionId, cleanNickname(nickname))) {
      response.status(409).json({ error: "no finished game for this session yet" });
      return;
    }
    response.json(boardFromRows(db.rankedPlayers(), sessionId));
  });

  // ------------------------------------------------------------------ export
  app.get("/api/export.csv", (request, response) => {
    if (!adminToken) {
      response.status(503).json({ error: "Export is switched off: ADMIN_TOKEN is not set." });
      return;
    }
    // The token may come as "Authorization: Bearer <token>" or as ?token=<token>.
    const header = request.get("authorization") ?? "";
    const given = header.startsWith("Bearer ") ? header.slice(7) : request.query.token;
    if (typeof given !== "string" || !sameSecret(given, adminToken)) {
      response.status(401).json({ error: "Missing or wrong token." });
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    response.set("Content-Type", "text/csv; charset=utf-8");
    response.set("Content-Disposition", `attachment; filename="saerg-events-${date}.csv"`);
    response.set("Cache-Control", "no-store");
    // A byte-order mark makes Excel read the file as UTF-8.
    response.send(BYTE_ORDER_MARK + eventsToCsv(db.allEvents()));
  });

  // ----------------------------------------------------------------- errors
  app.use((_request, response) => {
    response.status(404).json({ error: "Not found." });
  });
  // Express recognises an error handler by its four parameters.
  app.use((error, _request, response, _next) => {
    const status = error.status ?? error.statusCode ?? 500;
    if (status >= 500) console.error("[analytics]", error);
    response.status(status).json({ error: status === 413 ? "Request too large." : "Bad request." });
  });

  return app;
}
