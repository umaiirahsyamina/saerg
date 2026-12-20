/**
 * screenParts.ts — small building blocks shared by the full-page screens
 * (consent, title, quiz, ending, feedback, thanks), so they all look alike.
 */
import type { LeaderboardClient } from "../analytics/LeaderboardClient";
import type { Game } from "../core/Game";
import type { Session } from "../core/Session";
import text from "../data/text.json";
import { el } from "./dom";

/** What every screen is given when it is created. */
export interface ScreenContext {
  game: Game;
  session: Session;
  /** Lets the browser play sound. Called on the consent button (browsers require a click). */
  unlockAudio: () => void;
  /** Plays a voice line by its ID (Aina's voicemail on the ending screen). */
  playVoice: (voiceId: string) => void;
  /**
   * Researcher tools, present only with ?researcher=1 in the address:
   * download this computer's session data, and how many events are still unsent.
   */
  researcher?: { download: () => void; unsentCount: () => number };
  /** The public leaderboard on the THANKS screen (needs the analytics server). */
  leaderboard?: LeaderboardClient;
}

/** A function that builds one screen and returns its root element. */
export type ScreenBuilder = (context: ScreenContext) => HTMLElement;

/** The panel every screen sits in. `wide` suits forms and tables. */
export function screenPanel(wide = false): HTMLElement {
  return el("section", wide ? "panel screen screen-wide" : "panel screen");
}

/** A screen heading. It can receive focus so screen readers announce the new page. */
export function screenHeading(title: string): HTMLHeadingElement {
  const heading = el("h1", "screen-title", title);
  heading.tabIndex = -1;
  return heading;
}

/** A standard menu button. All buttons share one look (CLAUDE.md Section 5). */
export function menuButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = el("button", "menu-button", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

/** A row of buttons at the bottom of a screen. */
export function buttonRow(...buttons: HTMLElement[]): HTMLElement {
  const row = el("div", "screen-buttons");
  row.append(...buttons);
  return row;
}

/** One badge to draw: its name, how it is earned, and whether it was earned. */
export interface BadgeView {
  name: string;
  how: string;
  earned: boolean;
}

/**
 * All 9 badges (6 scenario + 3 bonus) for the ending screen.
 * @param earned scenario badge names and bonus badge IDs from the game result.
 */
export function allBadges(game: Game, earned: string[]): BadgeView[] {
  const scenarioBadges = game.scenarios.map((scenario) => ({
    name: scenario.badge,
    how: `${scenario.title}: ${text.badges.scenarioHow.toLowerCase()}`,
    earned: earned.includes(scenario.badge),
  }));
  const bonus = (["cleanEscape", "speedEscaper", "reporter"] as const).map((id) => ({
    name: text.badges[id].name,
    how: text.badges[id].how,
    earned: earned.includes(id),
  }));
  return [...scenarioBadges, ...bonus];
}

/** Draws badges as a grid: earned in colour, missed greyed out. */
export function badgeGrid(badges: BadgeView[]): HTMLElement {
  const list = el("ul", "hud-badges");
  for (const badge of badges) {
    const item = el("li", badge.earned ? "hud-badge is-earned" : "hud-badge");
    item.append(
      el("strong", "", badge.name),
      el("span", "", badge.how),
      el("em", "", badge.earned ? text.hud.badgeEarned : text.hud.badgeMissed),
    );
    list.append(item);
  }
  return list;
}
