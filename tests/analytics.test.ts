import { describe, expect, it } from "vitest";

import {
  AnalyticsClient,
  STORAGE_KEY,
  type AnalyticsOptions,
} from "../src/analytics/AnalyticsClient";
import { connectAnalytics } from "../src/analytics/connectAnalytics";
import type { AnalyticsEvent } from "../src/analytics/events";
import { Game } from "../src/core/Game";
import { Session } from "../src/core/Session";
import { SCENARIOS } from "./helpers";

/** A stand-in for localStorage. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    stored: () => JSON.parse(data.get(STORAGE_KEY) ?? "[]") as AnalyticsEvent[],
  };
}

/** A stand-in for fetch that records requests and answers with `status`. */
function fakeFetch(status = 200) {
  const requests: { url: string; events: AnalyticsEvent[] }[] = [];
  let reply = status;
  const fetchFn = (async (url: string, init?: RequestInit) => {
    requests.push({ url, events: JSON.parse(String(init?.body)).events });
    if (reply === 0) throw new TypeError("Failed to fetch");
    return new Response("{}", { status: reply });
  }) as unknown as typeof fetch;
  return { fetchFn, requests, setStatus: (value: number) => (reply = value) };
}

let ids = 0;
function makeClient(options: Partial<AnalyticsOptions> = {}) {
  const storage = fakeStorage();
  const network = fakeFetch();
  const client = new AnalyticsClient({
    apiUrl: "https://api.example/",
    storage,
    fetch: network.fetchFn,
    now: () => new Date("2026-11-21T09:00:00Z"),
    newId: () => `event-${String(++ids).padStart(4, "0")}`,
    ...options,
  });
  return { client, storage, network };
}

describe("AnalyticsClient: recording", () => {
  it("records nothing before consent", () => {
    const { client, storage } = makeClient();
    client.track("replay_start", { replayNumber: 1 });
    expect(client.unsent).toEqual([]);
    expect(storage.stored()).toEqual([]);
  });

  it("adds the common fields to every event", () => {
    const { client } = makeClient({ isReplay: () => true });
    client.setIdentity("session-abc-123", "P001");
    client.track("hint_used", { scenarioId: "phishing", flagId: "phishing-sender" });
    expect(client.unsent[0]).toMatchObject({
      event: "hint_used",
      sessionId: "session-abc-123",
      participantCode: "P001",
      ts: "2026-11-21T09:00:00.000Z",
      isReplay: true,
      scenarioId: "phishing",
      flagId: "phishing-sender",
    });
    expect(client.unsent[0].eventId).toMatch(/^event-/);
  });

  it("keeps the queue in storage straight away", () => {
    const { client, storage } = makeClient();
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 1 });
    expect(storage.stored()).toHaveLength(1);
  });
});

describe("AnalyticsClient: delivery", () => {
  it("posts the queue to /api/events and forgets delivered events", async () => {
    const { client, storage, network } = makeClient();
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 1 });
    client.track("replay_start", { replayNumber: 2 });
    await client.flush();
    expect(network.requests).toHaveLength(1);
    expect(network.requests[0].url).toBe("https://api.example/api/events");
    expect(network.requests[0].events).toHaveLength(2);
    expect(client.unsent).toEqual([]);
    expect(storage.stored()).toEqual([]);
    expect(client.status).toBe("delivered");
  });

  it("keeps events when the server is unreachable, and sends them later", async () => {
    const { client, network } = makeClient();
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 1 });
    network.setStatus(0);
    await client.flush();
    expect(client.unsent).toHaveLength(1);
    expect(client.status).toBe("unreachable");
    network.setStatus(503);
    await client.flush();
    expect(client.unsent).toHaveLength(1);
    network.setStatus(200);
    await client.flush();
    expect(client.unsent).toEqual([]);
  });

  it("sends a large queue in batches of 100", async () => {
    const { client, network } = makeClient();
    client.setIdentity("session-abc-123", "P001");
    for (let i = 0; i < 250; i++) client.track("replay_start", { replayNumber: i });
    await client.flush();
    expect(network.requests.map((request) => request.events.length)).toEqual([100, 100, 50]);
  });

  it("with no server address, keeps everything on the computer and never sends", async () => {
    const { client, network, storage } = makeClient({ apiUrl: "" });
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 1 });
    await client.flush();
    client.flushOnExit();
    expect(network.requests).toEqual([]);
    expect(storage.stored()).toHaveLength(1);
    expect(client.status).toBe("no-server");
  });

  it("picks up events left unsent by an earlier visit", async () => {
    const storage = fakeStorage();
    const first = new AnalyticsClient({ apiUrl: "", storage, newId: () => "old-event-0001" });
    first.setIdentity("session-old-111", "P002");
    first.track("replay_start", { replayNumber: 1 });

    const network = fakeFetch();
    const second = new AnalyticsClient({
      apiUrl: "https://api.example",
      storage,
      fetch: network.fetchFn,
    });
    expect(second.unsent).toHaveLength(1);
    await second.flush();
    expect(network.requests[0].events[0]).toMatchObject({
      eventId: "old-event-0001",
      sessionId: "session-old-111",
    });
  });

  it("survives broken or unavailable storage", () => {
    const broken = {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    const client = new AnalyticsClient({ apiUrl: "", storage: broken });
    client.setIdentity("session-abc-123", "P001");
    expect(() => client.track("replay_start", { replayNumber: 1 })).not.toThrow();
    expect(client.unsent).toHaveLength(1);
  });
});

describe("AnalyticsClient: page closing", () => {
  it("hands the queue to sendBeacon as plain text and keeps a copy until confirmed", async () => {
    const beacons: { url: string; type: string; body: string }[] = [];
    const { client, storage } = makeClient({
      sendBeacon: (url, data) => {
        beacons.push({ url, type: data.type, body: "" });
        void data.text().then((body) => (beacons[beacons.length - 1].body = body));
        return true;
      },
    });
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 1 });
    client.flushOnExit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(beacons).toHaveLength(1);
    expect(beacons[0].url).toBe("https://api.example/api/events");
    expect(beacons[0].type).toBe("text/plain");
    expect(JSON.parse(beacons[0].body).events).toHaveLength(1);
    // Still stored: if the beacon is lost it is sent next visit; the server ignores a repeat.
    expect(storage.stored()).toHaveLength(1);
  });
});

describe("AnalyticsClient: researcher download", () => {
  it("contains this visit's events and every unsent one, each once", async () => {
    const storage = fakeStorage();
    const earlier = new AnalyticsClient({ apiUrl: "", storage, newId: () => "unsent-0001" });
    earlier.setIdentity("session-old-111", "P002");
    earlier.track("replay_start", { replayNumber: 1 });

    const { client } = makeClient({ apiUrl: "", storage });
    client.setIdentity("session-abc-123", "P001");
    client.track("replay_start", { replayNumber: 2 });
    const data = client.exportData() as { events: AnalyticsEvent[]; unsentCount: number };
    expect(data.events.map((event) => event.sessionId).sort()).toEqual([
      "session-abc-123",
      "session-old-111",
    ]);
    expect(data.unsentCount).toBe(2);
  });
});

// ----------------------------------------------------------------------------
// Which game moments create which events (Section 11's table).
// ----------------------------------------------------------------------------

function connectedGame() {
  const game = new Game(SCENARIOS);
  const session = new Session();
  const { client } = makeClient({ apiUrl: "", isReplay: () => game.isReplay });
  connectAnalytics(game, session, client, {
    userAgent: "TestBrowser/1.0",
    now: () => new Date("2026-11-21T09:00:00Z"),
  });
  const names = () => client.visitEvents.map((event) => event.event);
  return { game, session, client, names };
}

/** Goes through consent and the pre-quiz into the lockdown. */
function playToLockdown(play: ReturnType<typeof connectedGame>): void {
  const { game, session } = play;
  game.goTo("CONSENT");
  session.start("P001", () => "session-abc-123");
  game.goTo("TITLE");
  game.goTo("PRE_QUIZ");
  session.preQuiz = { form: "A", score: 7, total: 12, answers: [] };
  game.goTo("INTRO");
  game.goTo("TUTORIAL");
  game.startLockdown();
}

describe("connectAnalytics", () => {
  it("records nothing until consent, then session_start with the browser and time", () => {
    const play = connectedGame();
    play.game.goTo("CONSENT");
    expect(play.names()).toEqual([]);
    play.session.start("P001", () => "session-abc-123");
    play.game.goTo("TITLE");
    expect(play.client.visitEvents[0]).toMatchObject({
      event: "session_start",
      participantCode: "P001",
      userAgent: "TestBrowser/1.0",
      timestamp: "2026-11-21T09:00:00.000Z",
    });
  });

  it("records the pre-quiz when the game moves past it", () => {
    const play = connectedGame();
    playToLockdown(play);
    expect(play.client.visitEvents[1]).toMatchObject({ event: "prequiz_submit", score: 7 });
  });

  it("records a scenario: start, red flag, hint, choice, report", () => {
    const play = connectedGame();
    playToLockdown(play);
    const { game } = play;
    game.beginInteraction();
    game.revealFlag("phishing-sender");
    game.useHint();
    game.recordChoice("email", "report", "safe");
    game.recordReport("it");
    game.resolveOutcome("safe");
    expect(play.names().slice(2)).toEqual([
      "scenario_start",
      "redflag_found",
      "hint_used",
      "choice_made",
      "reported",
    ]);
    expect(play.client.visitEvents[2]).toMatchObject({ scenarioId: "phishing", timeLeft: 600 });
    expect(play.client.visitEvents[5]).toMatchObject({
      scenarioId: "phishing",
      nodeId: "email",
      optionId: "report",
      outcome: "safe",
      attempt: 1,
    });
  });

  it("leaves outcome out of a choice that only leads to another step", () => {
    const play = connectedGame();
    playToLockdown(play);
    play.game.beginInteraction();
    play.game.recordChoice("email", "click");
    expect(play.client.visitEvents.at(-1)).not.toHaveProperty("outcome");
  });

  it("records a breach with the Breach Meter count", () => {
    const play = connectedGame();
    playToLockdown(play);
    play.game.beginInteraction();
    play.game.resolveOutcome("unsafe");
    expect(play.client.visitEvents.at(-1)).toMatchObject({
      event: "breach",
      scenarioId: "phishing",
      breachCount: 1,
    });
  });

  it("records game_end when the player quits", () => {
    const play = connectedGame();
    playToLockdown(play);
    play.game.tick(30);
    play.game.quit();
    expect(play.client.visitEvents.at(-1)).toMatchObject({
      event: "game_end",
      ending: "quit",
      timeUsed: 30,
      xp: 0,
      badges: [],
      breaches: 0,
    });
  });

  it("records day_end when a day's lockdown ends, before game_end", () => {
    const play = connectedGame();
    playToLockdown(play);
    const { game } = play;
    game.tick(100);
    game.debugAddBreach();
    game.debugAddBreach(); // Day 1 fails: the Breach Meter is full
    expect(play.client.visitEvents.at(-1)).toMatchObject({
      event: "day_end",
      day: 1,
      ending: "failed",
      timeUsed: 100,
      breaches: 2,
    });
    expect(play.names()).not.toContain("game_end"); // Day 2 is still to come
    game.finishFailure();
    game.startNextDay();
    game.startLockdown();
    game.tick(600); // Day 2 runs out of time: the game ends
    expect(play.names().slice(-2)).toEqual(["day_end", "game_end"]);
    expect(play.client.visitEvents.at(-2)).toMatchObject({ day: 2, ending: "failed" });
    expect(play.client.visitEvents.at(-1)).toMatchObject({ ending: "failed", breaches: 2 });
  });

  it("records the post-quiz and the survey, then a replay marked as a replay", () => {
    const play = connectedGame();
    playToLockdown(play);
    const { game, session } = play;
    game.debugJumpToState("ENDING");
    game.continueAfterEnding(); // → POST_QUIZ
    session.postQuiz = { form: "B", score: 10, total: 12, answers: [] };
    game.goTo("FEEDBACK");
    session.survey = { sus: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], meega: [5], open1: "Calls", open2: "" };
    game.goTo("THANKS");
    game.replay();
    expect(play.names().slice(-3)).toEqual(["postquiz_submit", "survey_submit", "replay_start"]);
    expect(play.client.visitEvents.at(-1)).toMatchObject({ replayNumber: 1, isReplay: true });
    expect(play.client.visitEvents.at(-2)).toMatchObject({ isReplay: false, open1: "Calls" });
  });

  it("never records a questionnaire twice", () => {
    const play = connectedGame();
    playToLockdown(play);
    play.game.debugJumpToState("PRE_QUIZ");
    play.game.goTo("INTRO");
    expect(play.names().filter((name) => name === "prequiz_submit")).toHaveLength(1);
  });
});
