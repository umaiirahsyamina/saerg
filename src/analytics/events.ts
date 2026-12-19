/**
 * events.ts — the research events and their fields (CLAUDE.md Section 11).
 *
 * The analytics server accepts exactly these (server/src/events.js checks the
 * same list), so TypeScript stops the game from ever sending anything else.
 */
import type { QuizAnswer } from "../core/Quiz";

/** The fields of each event, besides the common ones every event carries. */
export interface EventFields {
  session_start: { participantCode: string; userAgent: string; timestamp: string };
  prequiz_submit: { score: number; answers: QuizAnswer[] };
  scenario_start: { scenarioId: string; timeLeft: number };
  redflag_found: { scenarioId: string; flagId: string };
  hint_used: { scenarioId: string; flagId: string };
  choice_made: {
    scenarioId: string;
    nodeId: string;
    optionId: string;
    outcome?: string;
    secondsSinceScenarioStart: number;
    attempt: number;
  };
  reported: { scenarioId: string; channel: string };
  /** breachCount is the Breach Meter of the scenario's own day. */
  breach: { scenarioId: string; breachCount: number };
  /** One day's lockdown ended (day 1 or 2). XP, breaches and time are for that day only. */
  day_end: { day: number; ending: string; timeUsed: number; xp: number; breaches: number };
  game_end: { ending: string; timeUsed: number; xp: number; badges: string[]; breaches: number };
  postquiz_submit: { score: number; answers: QuizAnswer[] };
  survey_submit: { sus: number[]; meega: number[]; open1: string; open2: string };
  replay_start: { replayNumber: number };
}

export type EventName = keyof EventFields;

/** The fields every event carries. */
export interface CommonFields {
  /** Random ID, so the server can ignore an event that arrives twice. */
  eventId: string;
  event: EventName;
  sessionId: string;
  participantCode: string;
  /** When it happened, as ISO date-time text. */
  ts: string;
  isReplay: boolean;
}

/** One recorded event: the common fields plus its own. */
export type AnalyticsEvent = CommonFields & Record<string, unknown>;
