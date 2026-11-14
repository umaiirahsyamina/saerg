/**
 * loadingScreen.ts — the BOOT screen: a title and a real progress bar that
 * follows the model downloads (CLAUDE.md Section 8.1).
 */
import text from "../data/text.json";

export interface LoadingScreen {
  /** Update the bar. `fraction` goes from 0 to 1. */
  setProgress(fraction: number): void;
  /** Remove the screen once the world is ready. */
  hide(): void;
}

export function showLoadingScreen(uiRoot: HTMLElement): LoadingScreen {
  const screen = document.createElement("section");
  screen.className = "loading-screen";

  const title = document.createElement("h1");
  title.className = "loading-title";
  title.textContent = text.loading.title;

  // <progress> is the accessible, native element for a loading bar.
  const bar = document.createElement("progress");
  bar.className = "loading-bar";
  bar.max = 100;
  bar.value = 0;
  bar.setAttribute("aria-label", text.loading.title);

  const percent = document.createElement("p");
  percent.className = "loading-percent";
  percent.textContent = "0%";

  screen.append(title, bar, percent);
  uiRoot.append(screen);

  return {
    setProgress(fraction: number): void {
      const value = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
      bar.value = value;
      percent.textContent = `${value}%`;
    },
    hide(): void {
      screen.remove();
    },
  };
}
