/**
 * ending.ts — the ENDING screen (CLAUDE.md Section 8.8):
 *
 *   - rank over both days (Clean Escape / Escaped / Lockdown Failed), time used, XP,
 *     breaches, and one line per day
 *   - all 9 badges: earned in colour, missed greyed out
 *   - Aina's voicemail: AIN_04 (clean), AIN_05 (escaped) or AIN_06 (failed), played
 *     as the screen opens, with its words shown as the subtitle
 *   - Escaped: the scenarios that were breached
 *   - Lockdown Failed: the scenarios reached and the red flags missed
 *   - the button "Write the incident report"
 */
import { formatTime } from "../core/Timer";
import text from "../data/text.json";
import voiceJson from "../data/voice.json";
import { el, fill } from "./dom";
import {
  allBadges,
  badgeGrid,
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

const voiceLines = voiceJson.lines as Record<string, { speaker: string; subtitle: string }>;

/** A titled bullet list. */
function listSection(title: string, items: string[]): HTMLElement {
  const section = el("div", "ending-section");
  const list = el("ul", "ending-list");
  items.forEach((item) => list.append(el("li", "", item)));
  section.append(el("h2", "", title), list);
  return section;
}

export const createEndingScreen: ScreenBuilder = ({ game, playVoice }) => {
  const panel = screenPanel(true);
  const result = game.result;
  if (!result) {
    // Cannot normally happen: the game always records a result before ENDING.
    panel.append(screenHeading(text.endings.quit));
    return panel;
  }
  const copy = text.ending;
  const failed = result.ending === "failed";

  // -------------------------------------------------------------------- rank
  const heading = screenHeading(text.endings[result.ending]);
  heading.classList.add(failed ? "ending-rank-failed" : "ending-rank-escaped");

  let summary = "";
  if (result.ending === "clean") {
    summary = copy.summary.clean;
  } else if (result.ending === "escaped") {
    summary = copy.summary.escaped;
  } else if (failed) {
    summary =
      result.failReason === "timeout" ? copy.summary.failedTimeout : copy.summary.failedBreaches;
  }

  // ------------------------------------------------------------------- stats
  const stats = el("dl", "ending-stats");
  const addStat = (label: string, value: string): void => {
    const block = el("div");
    block.append(el("dt", "", label), el("dd", "", value));
    stats.append(block);
  };
  addStat(copy.timeUsed, formatTime(result.timeUsed));
  addStat(copy.xp, String(result.xp));
  addStat(copy.breaches, String(result.breaches));

  panel.append(heading, el("p", "screen-text", summary), stats);

  // One line per day: how it ended, breaches, XP and time.
  if (result.days.length > 0) {
    panel.append(
      listSection(
        copy.daysTitle,
        result.days.map((day) =>
          fill(copy.dayLine, {
            day: day.day,
            title: game.days.find((entry) => entry.day === day.day)?.title ?? "",
            result: text.endings[day.ending],
            breaches: day.breaches,
            xp: day.xp,
            time: formatTime(day.timeUsed),
          }),
        ),
      ),
    );
  }

  // --------------------------------------------------------------- voicemail
  const voiceId = copy.voicemailIds[result.ending as keyof typeof copy.voicemailIds];
  const line = voiceId ? voiceLines[voiceId] : undefined;
  if (line) {
    const voicemail = el("blockquote", "ending-voicemail");
    voicemail.append(
      el("span", "ending-voicemail-label", `${copy.voicemail} · ${line.speaker}`),
      el("p", "", line.subtitle),
    );
    // The voicemail plays as the screen opens; the button plays it again.
    const again = el("button", "menu-button ending-voicemail-again", copy.playVoicemail);
    again.type = "button";
    again.addEventListener("click", () => playVoice(voiceId));
    voicemail.append(again);
    panel.append(voicemail);
    playVoice(voiceId);
  }

  // ----------------------------------------------- what went wrong (if any)
  const titleOf = (scenarioId: string): string =>
    game.scenarios.find((scenario) => scenario.id === scenarioId)?.title ?? scenarioId;

  if (result.ending === "escaped" && result.breachedScenarios.length > 0) {
    panel.append(listSection(copy.breachedTitle, result.breachedScenarios.map(titleOf)));
  }

  if (failed) {
    const reached = game.scenarios.filter((scenario) =>
      result.reachedScenarios.includes(scenario.id),
    );
    if (reached.length > 0) {
      panel.append(
        listSection(
          copy.reachedTitle,
          reached.map((scenario) => scenario.title),
        ),
      );
    }
    // Red flags of the reached scenarios that the player never found by inspecting.
    const missed = reached.flatMap((scenario) => {
      const found = game.flagsFound(scenario.id);
      return scenario.redFlags
        .filter((flag) => !found.includes(flag.id))
        .map((flag) => `${scenario.title}: ${flag.text}`);
    });
    panel.append(listSection(copy.missedTitle, missed.length > 0 ? missed : [copy.noneMissed]));
  }

  // ------------------------------------------------------------------ badges
  const badges = el("div", "ending-section");
  badges.append(el("h2", "", copy.badges), badgeGrid(allBadges(game, result.badges)));
  panel.append(badges);

  // On a replay the quizzes are skipped, so the button simply continues.
  panel.append(
    buttonRow(
      menuButton(game.isReplay ? copy.continueReplay : copy.report, () =>
        game.continueAfterEnding(),
      ),
    ),
  );
  return panel;
};
