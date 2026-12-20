/**
 * leaderboard.ts — the leaderboard section of the THANKS screen.
 *
 *   - shows the top 10 players (nickname, XP, time used), best first,
 *   - a player who has not joined can type a nickname and join; leaving it
 *     out keeps them off the board,
 *   - once joined, their row is marked "(you)", and their place is shown
 *     even when it is outside the top 10.
 *
 * Shown on the THANKS screen only (after both quizzes and the survey), so the
 * ranking cannot affect the participant's quiz or feedback answers.
 * All text comes from text.json ("thanks.leaderboard").
 */
import {
  formatTimeUsed,
  isValidNickname,
  LeaderboardError,
  type LeaderboardBoard,
  type LeaderboardClient,
  type LeaderboardEntry,
} from "../analytics/LeaderboardClient";
import text from "../data/text.json";
import { el, fill } from "./dom";
import { menuButton } from "./screenParts";

export function createLeaderboardSection(client: LeaderboardClient | undefined): HTMLElement {
  const copy = text.thanks.leaderboard;
  const section = el("section", "leaderboard");
  section.setAttribute("aria-labelledby", "leaderboard-title");
  const heading = el("h2", "leaderboard-title", copy.title);
  heading.id = "leaderboard-title";

  // Announces loading, errors and "You are #3 of 12" to screen readers.
  const status = el("p", "screen-note leaderboard-status", copy.loading);
  status.setAttribute("role", "status");

  // ------------------------------------------------------------ the table
  const table = el("table", "leaderboard-table");
  const head = el("thead");
  const headRow = el("tr");
  for (const title of [copy.rank, copy.player, copy.xp, copy.timeUsed]) {
    const cell = el("th", "", title);
    cell.scope = "col";
    headRow.append(cell);
  }
  head.append(headRow);
  const body = el("tbody");
  table.append(head, body);
  table.hidden = true;

  // ------------------------------------------------------------- the form
  const form = el("form", "leaderboard-form");
  form.append(el("p", "screen-text", copy.intro));
  const field = el("div", "field");
  const label = el("label", "field-label", copy.nicknameLabel);
  const input = el("input", "field-input");
  input.type = "text";
  input.id = "leaderboard-nickname";
  input.maxLength = 20;
  input.autocomplete = "off";
  input.spellcheck = false;
  label.htmlFor = input.id;
  const hint = el("p", "field-hint", copy.nicknameHint);
  hint.id = "leaderboard-nickname-hint";
  input.setAttribute("aria-describedby", hint.id);
  const error = el("p", "field-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  field.append(label, input, hint, error);
  const join = menuButton(copy.join, () => undefined);
  join.type = "submit";
  form.append(field, join);
  form.hidden = true;

  section.append(heading, form, status, table);

  /** One table row. Your own row is marked so it stands out (and is read as "(you)"). */
  function row(entry: LeaderboardEntry): HTMLTableRowElement {
    const tableRow = el("tr", entry.isYou ? "is-you" : "");
    const rank = el("th", "", String(entry.rank));
    rank.scope = "row";
    const name = el("td", "", entry.nickname);
    if (entry.isYou) {
      name.append(" ", el("span", "leaderboard-you", copy.you));
    }
    tableRow.append(
      rank,
      name,
      el("td", "", String(entry.xp)),
      el("td", "", formatTimeUsed(entry.timeUsed)),
    );
    return tableRow;
  }

  function show(board: LeaderboardBoard): void {
    body.replaceChildren(...board.top.map(row));
    // Outside the top 10: add your own row underneath.
    if (board.you && !board.top.some((entry) => entry.isYou)) {
      body.append(row(board.you));
    }
    table.hidden = board.top.length === 0;
    form.hidden = board.you !== null; // already on the board
    status.textContent = board.you
      ? fill(copy.yourRank, { rank: board.you.rank, total: board.total })
      : board.top.length === 0
        ? copy.empty
        : "";
  }

  function unavailable(): void {
    form.hidden = true;
    table.hidden = true;
    status.textContent = copy.unavailable;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!client) {
      return;
    }
    if (!isValidNickname(input.value)) {
      error.textContent = copy.invalid;
      error.hidden = false;
      input.focus();
      return;
    }
    error.hidden = true;
    join.disabled = true;
    join.textContent = copy.joining;
    client
      .join(input.value)
      .then(show)
      .catch((problem: unknown) => {
        const reason = problem instanceof LeaderboardError ? problem.problem : "unavailable";
        if (reason === "invalid") {
          error.textContent = copy.invalid;
          error.hidden = false;
        } else {
          status.textContent = reason === "not-finished" ? copy.notFinished : copy.unavailable;
        }
      })
      .finally(() => {
        join.disabled = false;
        join.textContent = copy.join;
      });
  });

  if (client?.available) {
    client.load().then(show, unavailable);
  } else {
    unavailable();
  }
  return section;
}
