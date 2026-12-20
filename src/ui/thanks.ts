/**
 * thanks.ts — the THANKS screen (CLAUDE.md Section 8.8):
 *
 *   - pre-quiz score next to post-quiz score
 *   - the six-habits card
 *   - "Scammed? Call your bank and NSRC 997 immediately."
 *   - the leaderboard (ui/leaderboard.ts): join with a nickname, see your rank
 *   - Play again (no consent, no quizzes) and Close
 *
 * With ?researcher=1 in the address, a "Download session data (JSON)" button
 * also appears (Section 11), for when the analytics server could not be reached.
 */
import text from "../data/text.json";
import { el, fill } from "./dom";
import { createLeaderboardSection } from "./leaderboard";
import {
  buttonRow,
  menuButton,
  screenHeading,
  screenPanel,
  type ScreenBuilder,
} from "./screenParts";

export const createThanksScreen: ScreenBuilder = ({ game, session, researcher, leaderboard }) => {
  const panel = screenPanel(true);
  const copy = text.thanks;

  panel.append(screenHeading(copy.title), el("p", "screen-text", copy.body));

  // Scores are shown only when both quizzes were completed (not after quitting early).
  if (session.preQuiz && session.postQuiz) {
    panel.append(
      el(
        "p",
        "thanks-scores",
        fill(copy.scores, {
          pre: session.preQuiz.score,
          post: session.postQuiz.score,
          total: session.postQuiz.total,
        }),
      ),
    );
  }

  // ---------------------------------------------------------- six habits card
  const table = el("table", "habits");
  const caption = el("caption", "", copy.habitsTitle);
  const head = el("thead");
  const headRow = el("tr");
  for (const title of [copy.habitsAttack, copy.habitsHabit]) {
    const cell = el("th", "", title);
    cell.scope = "col";
    headRow.append(cell);
  }
  head.append(headRow);
  const tableBody = el("tbody");
  for (const row of copy.habits) {
    const tableRow = el("tr");
    const attack = el("th", "", row.attack);
    attack.scope = "row";
    tableRow.append(attack, el("td", "", row.habit));
    tableBody.append(tableRow);
  }
  table.append(caption, head, tableBody);

  const closedNote = el("p", "screen-text", copy.closed);
  closedNote.setAttribute("role", "status");
  closedNote.hidden = true;

  panel.append(
    table,
    el("p", "thanks-scammed", copy.scammed),
    createLeaderboardSection(leaderboard),
    buttonRow(
      menuButton(copy.close, () => {
        // Browsers only let a page close a tab that it opened itself, so try,
        // and otherwise tell the participant they can close it.
        window.close();
        closedNote.hidden = false;
      }),
      menuButton(copy.playAgain, () => game.replay()),
    ),
    closedNote,
  );

  if (researcher) {
    const tools = el("div", "researcher-tools");
    tools.append(
      el("p", "screen-note", fill(copy.downloadNote, { n: researcher.unsentCount() })),
      buttonRow(menuButton(copy.download, researcher.download)),
    );
    panel.append(tools);
  }
  return panel;
};
