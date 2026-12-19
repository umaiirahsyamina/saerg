/**
 * dayBreak.ts — the DAY_BREAK screen between Day 1 and Day 2:
 *
 *   - how Day 1 ended (complete, or lockdown failed), time used, XP and breaches today
 *   - the attacks that got through today, if any
 *   - what happens on Day 2: the pantry, a fresh timer, Breach Meter and hints
 *   - the button "Continue to Day 2"
 *
 * A failed Day 1 still continues to Day 2, so every participant meets all six attacks.
 */
import { formatTime } from "../core/Timer";
import text from "../data/text.json";
import { el, fill } from "./dom";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

export const createDayBreakScreen: ScreenBuilder = ({ game }) => {
  const panel = screenPanel();
  const copy = text.dayBreak;
  const day = game.day.day;
  const result = game.dayHistory.find((entry) => entry.day === day);
  const next = game.days[game.dayIndex + 1];
  if (!result || !next) {
    // Cannot normally happen: a day result is always recorded before this screen.
    panel.append(screenHeading(fill(copy.titles.quit, { day })));
    return panel;
  }

  const failed = result.ending === "failed";
  const heading = screenHeading(fill(copy.titles[result.ending], { day }));
  heading.classList.add(failed ? "ending-rank-failed" : "ending-rank-escaped");

  let summary = copy.summary.escaped;
  if (result.ending === "clean") {
    summary = copy.summary.clean;
  } else if (failed) {
    summary =
      result.failReason === "timeout" ? copy.summary.failedTimeout : copy.summary.failedBreaches;
  }

  const stats = el("dl", "ending-stats");
  const addStat = (label: string, value: string): void => {
    const block = el("div");
    block.append(el("dt", "", label), el("dd", "", value));
    stats.append(block);
  };
  addStat(copy.timeUsed, formatTime(result.timeUsed));
  addStat(copy.xp, String(result.xp));
  addStat(copy.breaches, `${result.breaches} / ${game.rules.maxBreaches}`);

  panel.append(
    el("p", "screen-eyebrow", fill(copy.eyebrow, { day })),
    heading,
    el("p", "screen-text", summary),
    stats,
  );

  if (result.breachedScenarios.length > 0) {
    const section = el("div", "ending-section");
    const list = el("ul", "ending-list");
    for (const scenarioId of result.breachedScenarios) {
      const title = game.scenarios.find((scenario) => scenario.id === scenarioId)?.title;
      list.append(el("li", "", title ?? scenarioId));
    }
    section.append(el("h2", "", copy.breachedTitle), list);
    panel.append(section);
  }

  const nextSection = el("div", "ending-section");
  nextSection.append(
    el("h2", "", fill(copy.nextTitle, { day: next.day })),
    el("p", "screen-text", copy.next),
  );
  panel.append(
    nextSection,
    buttonRow(menuButton(fill(copy.continue, { day: next.day }), () => game.startNextDay())),
  );
  return panel;
};
