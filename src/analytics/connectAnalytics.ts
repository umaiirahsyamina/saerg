/**
 * connectAnalytics.ts — decides WHEN each research event is recorded.
 *
 *   session_start    consent given (leaving CONSENT)
 *   prequiz_submit   pre-quiz finished (leaving PRE_QUIZ)
 *   scenario_start   a scenario's object is used for the first time
 *   redflag_found    a red flag is found in inspect mode
 *   hint_used        a hint is used
 *   choice_made      any option is chosen in a scenario
 *   reported         a safe report is chosen (IT, block, 997, security)
 *   breach           an unsafe outcome
 *   day_end          one day's lockdown is won or lost (Day 1, then Day 2)
 *   game_end         the game is won, lost or quit
 *   postquiz_submit  post-quiz finished (leaving POST_QUIZ)
 *   survey_submit    feedback form submitted (leaving FEEDBACK)
 *   replay_start     "Play again"
 *
 * It only LISTENS to the game; it never changes it.
 */
import type { Game } from "../core/Game";
import type { Session } from "../core/Session";
import type { AnalyticsClient } from "./AnalyticsClient";

export interface AnalyticsContext {
  /** The browser's description of itself (navigator.userAgent), sent with session_start. */
  userAgent: string;
  now?: () => Date;
}

export function connectAnalytics(
  game: Game,
  session: Session,
  analytics: AnalyticsClient,
  context: AnalyticsContext,
): { startSession: () => void } {
  const now = context.now ?? (() => new Date());
  /** Questionnaires already sent this session, so a revisit cannot send one twice. */
  const sent = new Set<string>();

  /** Starts recording for this session (once consent exists) and sends session_start. */
  function startSession(): void {
    if (!session.hasConsented || analytics.isRecording) {
      return;
    }
    analytics.setIdentity(session.sessionId, session.participantCode);
    analytics.track("session_start", {
      participantCode: session.participantCode,
      userAgent: context.userAgent,
      timestamp: now().toISOString(),
    });
  }

  // The questionnaires are stored in the Session by their screens; they are
  // recorded at the moment the game moves past each screen.
  game.events.on("stateChanged", ({ from, to }) => {
    if (from === "CONSENT" && to === "TITLE") {
      startSession();
    } else if (from === "PRE_QUIZ" && session.preQuiz && !sent.has("pre")) {
      sent.add("pre");
      analytics.track("prequiz_submit", {
        score: session.preQuiz.score,
        answers: session.preQuiz.answers,
      });
    } else if (from === "POST_QUIZ" && session.postQuiz && !sent.has("post")) {
      sent.add("post");
      analytics.track("postquiz_submit", {
        score: session.postQuiz.score,
        answers: session.postQuiz.answers,
      });
    } else if (from === "FEEDBACK" && session.survey && !sent.has("survey")) {
      sent.add("survey");
      analytics.track("survey_submit", { ...session.survey });
    }
  });

  game.events.on("scenarioStarted", (event) => analytics.track("scenario_start", event));
  game.events.on("flagFound", (event) => analytics.track("redflag_found", event));
  game.events.on("hintUsed", ({ scenarioId, flagId }) =>
    analytics.track("hint_used", { scenarioId, flagId }),
  );

  game.events.on("choiceMade", (event) => {
    // Leave "outcome" out for choices that only lead to another step.
    const { outcome, ...rest } = event;
    analytics.track("choice_made", outcome ? { ...rest, outcome } : rest);
  });

  game.events.on("reported", (event) => analytics.track("reported", event));

  game.events.on("outcome", (result) => {
    if (result.breach) {
      analytics.track("breach", { scenarioId: result.scenarioId, breachCount: result.breachCount });
    }
  });

  game.events.on("dayEnded", (result) => {
    analytics.track("day_end", {
      day: result.day,
      ending: result.ending,
      timeUsed: Math.round(result.timeUsed * 10) / 10,
      xp: result.xp,
      breaches: result.breaches,
    });
  });

  game.events.on("ended", (result) => {
    analytics.track("game_end", {
      ending: result.ending,
      timeUsed: Math.round(result.timeUsed * 10) / 10,
      xp: result.xp,
      badges: result.badges,
      breaches: result.breaches,
    });
  });

  game.events.on("replay", ({ replayNumber }) => analytics.track("replay_start", { replayNumber }));

  // Returned so the debug panel can start recording when it skips the consent screen.
  return { startSession };
}

/** Saves the researcher's download as a .json file. */
export function downloadJson(data: object, fileName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before releasing the file.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
