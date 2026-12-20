/**
 * LeaderboardClient.ts — talks to the analytics server's leaderboard (THANKS screen).
 *
 *   load()          the top players, and "you" if this session is on the board
 *   join(nickname)  put this session on the board under a nickname
 *
 * The browser never sends a score. The server ranks each session by the
 * `game_end` event it already received, so before joining, any events still
 * waiting here are delivered first (`deliverEvents`). If the server has not
 * stored the game_end yet, joining is tried again a few times.
 *
 * Players who never join are not on the board, and their real name is never shown.
 * Pure logic with injected fetch and wait, so it can be unit-tested.
 */

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  xp: number;
  /** Seconds used over both days. */
  timeUsed: number;
  isYou: boolean;
}

export interface LeaderboardBoard {
  top: LeaderboardEntry[];
  you: LeaderboardEntry | null;
  total: number;
}

/** Why joining did not work, so the screen can say the right thing. */
export type JoinProblem = "invalid" | "unavailable" | "not-finished";

export class LeaderboardError extends Error {
  constructor(readonly problem: JoinProblem) {
    super(problem);
  }
}

export interface LeaderboardOptions {
  /** The analytics server, e.g. "https://saerg-api.example.com". Empty = no leaderboard. */
  apiUrl: string;
  fetch: typeof fetch;
  /** This visit's random session ID (empty before consent). */
  sessionId: () => string;
  /** Sends the events still waiting on this computer (AnalyticsClient.flush). */
  deliverEvents: () => Promise<void>;
  /** Waits between tries (real time is fine: the THANKS screen has no game clock). */
  wait?: (milliseconds: number) => Promise<void>;
}

/** 2–20 characters: starts with a letter or digit, then letters, digits, spaces, . _ -
 *  The same rule as server/src/leaderboard.js. */
const NICKNAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,19}$/u;

export function cleanNickname(nickname: string): string {
  return nickname.trim().replace(/\s+/g, " ");
}

export function isValidNickname(nickname: string): boolean {
  return NICKNAME.test(cleanNickname(nickname));
}

/** 754 seconds → "12:34". */
export function formatTimeUsed(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** How many times to try joining while the server catches up with the game_end event. */
const JOIN_TRIES = 4;
const RETRY_MS = 1500;

export class LeaderboardClient {
  private readonly endpoint: string;
  private readonly options: LeaderboardOptions;

  constructor(options: LeaderboardOptions) {
    this.options = options;
    this.endpoint = options.apiUrl ? `${options.apiUrl.replace(/\/+$/, "")}/api/leaderboard` : "";
  }

  /** False when no server is set (VITE_API_URL is empty): the screen says it is unavailable. */
  get available(): boolean {
    return this.endpoint !== "";
  }

  /** The current board. Throws LeaderboardError("unavailable") if the server cannot be reached. */
  async load(): Promise<LeaderboardBoard> {
    if (!this.available) {
      throw new LeaderboardError("unavailable");
    }
    const sessionId = this.options.sessionId();
    const url = sessionId
      ? `${this.endpoint}?sessionId=${encodeURIComponent(sessionId)}`
      : this.endpoint;
    try {
      const response = await this.options.fetch(url);
      if (response.ok) {
        return (await response.json()) as LeaderboardBoard;
      }
    } catch {
      // handled below
    }
    throw new LeaderboardError("unavailable");
  }

  /** Puts this session on the board. Returns the new board. */
  async join(nickname: string): Promise<LeaderboardBoard> {
    if (!isValidNickname(nickname)) {
      throw new LeaderboardError("invalid");
    }
    if (!this.available || !this.options.sessionId()) {
      throw new LeaderboardError("unavailable");
    }
    const wait = this.options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

    for (let attempt = 1; attempt <= JOIN_TRIES; attempt++) {
      // The score is read from the game_end event, so make sure it has been sent.
      await this.options.deliverEvents();
      let response: Response;
      try {
        response = await this.options.fetch(this.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: this.options.sessionId(),
            nickname: cleanNickname(nickname),
          }),
        });
        if (response.ok) {
          return (await response.json()) as LeaderboardBoard;
        }
      } catch {
        throw new LeaderboardError("unavailable");
      }
      const status = response.status;
      if (status === 400) {
        throw new LeaderboardError("invalid");
      }
      if (status !== 409) {
        throw new LeaderboardError("unavailable");
      }
      // 409: the server has no finished game for this session yet. Try again shortly.
      if (attempt < JOIN_TRIES) {
        await wait(RETRY_MS);
      }
    }
    throw new LeaderboardError("not-finished");
  }
}
