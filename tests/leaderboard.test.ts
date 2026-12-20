/**
 * The leaderboard client (THANKS screen): nickname rules, time format, and how
 * joining works with the server (score never sent; retry while the game_end
 * event is still on its way).
 */
import { describe, expect, it, vi } from "vitest";

import {
  cleanNickname,
  formatTimeUsed,
  isValidNickname,
  LeaderboardClient,
  LeaderboardError,
  type LeaderboardBoard,
} from "../src/analytics/LeaderboardClient";

const BOARD: LeaderboardBoard = {
  top: [{ rank: 1, nickname: "Ace", xp: 600, timeUsed: 754, isYou: true }],
  you: { rank: 1, nickname: "Ace", xp: 600, timeUsed: 754, isYou: true },
  total: 1,
};

/** A fake server that answers each request with the next status in the list. */
function fakeServer(statuses: number[]) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init });
    const status = statuses.shift() ?? 200;
    return new Response(JSON.stringify(status === 200 ? BOARD : { error: "x" }), { status });
  }) as unknown as typeof fetch;
  return { fetchFn, requests };
}

function client(fetchFn: typeof fetch, apiUrl = "https://api.example.com/") {
  const deliverEvents = vi.fn(async () => undefined);
  const leaderboard = new LeaderboardClient({
    apiUrl,
    fetch: fetchFn,
    sessionId: () => "11111111-2222-4333-8444-555555555555",
    deliverEvents,
    wait: async () => undefined,
  });
  return { leaderboard, deliverEvents };
}

describe("nicknames", () => {
  it("accepts 2 to 20 letters, digits, spaces, . _ -", () => {
    for (const nickname of ["Ace", "Jo", "Cyber_Cat 99", "A.B-C", "Zoë", "  Two  Spaces "]) {
      expect(isValidNickname(nickname), nickname).toBe(true);
    }
  });

  it("rejects anything else", () => {
    for (const nickname of ["", "A", "_lead", "<b>", "a@b.com", "x".repeat(21)]) {
      expect(isValidNickname(nickname), nickname).toBe(false);
    }
  });

  it("tidies spaces", () => {
    expect(cleanNickname("  Two   Spaces ")).toBe("Two Spaces");
  });
});

describe("formatTimeUsed", () => {
  it("shows minutes and seconds", () => {
    expect(formatTimeUsed(754)).toBe("12:34");
    expect(formatTimeUsed(5)).toBe("0:05");
    expect(formatTimeUsed(-3)).toBe("0:00");
  });
});

describe("LeaderboardClient", () => {
  it("is unavailable without a server address", async () => {
    const { leaderboard } = client(fakeServer([]).fetchFn, "");
    expect(leaderboard.available).toBe(false);
    await expect(leaderboard.load()).rejects.toThrow(LeaderboardError);
  });

  it("loads the board for this session", async () => {
    const server = fakeServer([200]);
    const { leaderboard } = client(server.fetchFn);
    expect(await leaderboard.load()).toEqual(BOARD);
    expect(server.requests[0].url).toBe(
      "https://api.example.com/api/leaderboard?sessionId=11111111-2222-4333-8444-555555555555",
    );
  });

  it("joins with the nickname only (never a score), after sending waiting events", async () => {
    const server = fakeServer([200]);
    const { leaderboard, deliverEvents } = client(server.fetchFn);
    expect(await leaderboard.join("  Ace ")).toEqual(BOARD);
    expect(deliverEvents).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(server.requests[0].init?.body)) as Record<string, unknown>;
    expect(sent).toEqual({ sessionId: "11111111-2222-4333-8444-555555555555", nickname: "Ace" });
  });

  it("tries again while the server has not got the finished game yet", async () => {
    const server = fakeServer([409, 409, 200]);
    const { leaderboard, deliverEvents } = client(server.fetchFn);
    expect(await leaderboard.join("Ace")).toEqual(BOARD);
    expect(deliverEvents).toHaveBeenCalledTimes(3);
  });

  it("gives up with 'not-finished' when there is no finished game", async () => {
    const { leaderboard } = client(fakeServer([409, 409, 409, 409]).fetchFn);
    await expect(leaderboard.join("Ace")).rejects.toMatchObject({ problem: "not-finished" });
  });

  it("refuses a bad nickname without asking the server", async () => {
    const server = fakeServer([]);
    const { leaderboard } = client(server.fetchFn);
    await expect(leaderboard.join("<b>")).rejects.toMatchObject({ problem: "invalid" });
    expect(server.requests).toHaveLength(0);
  });

  it("reports an unreachable server", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;
    const { leaderboard } = client(failing);
    await expect(leaderboard.join("Ace")).rejects.toMatchObject({ problem: "unavailable" });
    await expect(leaderboard.load()).rejects.toMatchObject({ problem: "unavailable" });
  });
});
