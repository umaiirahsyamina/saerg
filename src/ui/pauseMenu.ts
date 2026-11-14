/**
 * pauseMenu.ts — the pause menu (CLAUDE.md Section 8.9):
 *
 *   Resume · Settings · Quit
 *   Settings: master volume, voice volume, mouse sensitivity, subtitles on/off, subtitle size
 *   Quit asks for confirmation first.
 *
 * It has three "pages" (main, settings, quit confirmation) inside one dialog.
 * The menu only shows controls and reports clicks; opening it, stopping the
 * timer and quitting are done by the code that creates it (main.ts).
 */
import { MOUSE_SENSITIVITY_RANGE, type Settings, type SettingsValues } from "../core/Settings";
import text from "../data/text.json";
import { el } from "./dom";

export interface PauseMenu {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  onResume: () => void;
  onQuit: () => void;
}

type Page = "main" | "settings" | "quit";

/** A labelled slider row. Returns the row and the <input> inside it. */
function sliderRow(
  label: string,
  min: number,
  max: number,
  step: number,
): { row: HTMLElement; input: HTMLInputElement; value: HTMLElement } {
  const row = el("label", "pause-row");
  const input = el("input");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  const value = el("span", "pause-value");
  row.append(el("span", "pause-row-label", label), input, value);
  return { row, input, value };
}

export function createPauseMenu(uiRoot: HTMLElement, settings: Settings): PauseMenu {
  const backdrop = el("div", "pause-backdrop");
  backdrop.hidden = true;

  const dialog = el("section", "panel pause-dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "pause-title");
  backdrop.append(dialog);
  uiRoot.append(backdrop);

  const button = (label: string, className = "menu-button"): HTMLButtonElement => {
    const element = el("button", className, label);
    element.type = "button";
    return element;
  };

  // ------------------------------------------------------------- main page
  const mainPage = el("div", "pause-page");
  const title = el("h2", "", text.pause.title);
  title.id = "pause-title";
  const resumeButton = button(text.pause.resume);
  const settingsButton = button(text.pause.settings);
  const quitButton = button(text.pause.quit);
  mainPage.append(title, resumeButton, settingsButton, quitButton);

  // --------------------------------------------------------- settings page
  const settingsPage = el("div", "pause-page");
  const master = sliderRow(text.pause.masterVolume, 0, 1, 0.05);
  const voice = sliderRow(text.pause.voiceVolume, 0, 1, 0.05);
  const mouse = sliderRow(
    text.pause.mouseSensitivity,
    MOUSE_SENSITIVITY_RANGE.min,
    MOUSE_SENSITIVITY_RANGE.max,
    0.1,
  );

  const subtitlesRow = el("label", "pause-row");
  const subtitlesInput = el("input");
  subtitlesInput.type = "checkbox";
  subtitlesRow.append(el("span", "pause-row-label", text.pause.subtitles), subtitlesInput);

  const sizeRow = el("label", "pause-row");
  const sizeSelect = el("select");
  for (const [value, label] of Object.entries(text.pause.subtitleSizes)) {
    const option = el("option", "", label);
    option.value = value;
    sizeSelect.append(option);
  }
  sizeRow.append(el("span", "pause-row-label", text.pause.subtitleSize), sizeSelect);

  const backButton = button(text.pause.back);
  settingsPage.append(
    el("h2", "", text.pause.settings),
    master.row,
    voice.row,
    mouse.row,
    subtitlesRow,
    sizeRow,
    backButton,
  );

  // ------------------------------------------------------- quit confirmation
  const quitPage = el("div", "pause-page");
  const confirmButton = button(text.pause.quitConfirm);
  const cancelButton = button(text.pause.quitCancel);
  quitPage.append(
    el("h2", "", text.pause.quitTitle),
    el("p", "pause-text", text.pause.quitBody),
    cancelButton,
    confirmButton,
  );

  dialog.append(mainPage, settingsPage, quitPage);

  /** Shows one page and moves keyboard focus to its first control. */
  function show(page: Page): void {
    mainPage.hidden = page !== "main";
    settingsPage.hidden = page !== "settings";
    quitPage.hidden = page !== "quit";
    const visible = page === "main" ? mainPage : page === "settings" ? settingsPage : quitPage;
    visible.querySelector<HTMLElement>("button, input, select")?.focus();
  }

  // Keep the controls in step with the saved settings.
  settings.subscribe((values: SettingsValues) => {
    master.input.value = String(values.masterVolume);
    master.value.textContent = `${Math.round(values.masterVolume * 100)}%`;
    voice.input.value = String(values.voiceVolume);
    voice.value.textContent = `${Math.round(values.voiceVolume * 100)}%`;
    mouse.input.value = String(values.mouseSensitivity);
    mouse.value.textContent = `${values.mouseSensitivity.toFixed(1)}×`;
    subtitlesInput.checked = values.subtitles;
    sizeSelect.value = values.subtitleSize;
    sizeSelect.disabled = !values.subtitles;
  });

  master.input.addEventListener("input", () =>
    settings.update({ masterVolume: Number(master.input.value) }),
  );
  voice.input.addEventListener("input", () =>
    settings.update({ voiceVolume: Number(voice.input.value) }),
  );
  mouse.input.addEventListener("input", () =>
    settings.update({ mouseSensitivity: Number(mouse.input.value) }),
  );
  subtitlesInput.addEventListener("change", () =>
    settings.update({ subtitles: subtitlesInput.checked }),
  );
  sizeSelect.addEventListener("change", () =>
    settings.update({ subtitleSize: sizeSelect.value as SettingsValues["subtitleSize"] }),
  );

  const menu: PauseMenu = {
    onResume: () => {},
    onQuit: () => {},
    get isOpen(): boolean {
      return !backdrop.hidden;
    },
    open(): void {
      backdrop.hidden = false;
      show("main");
    },
    close(): void {
      backdrop.hidden = true;
    },
  };

  resumeButton.addEventListener("click", () => menu.onResume());
  settingsButton.addEventListener("click", () => show("settings"));
  backButton.addEventListener("click", () => show("main"));
  quitButton.addEventListener("click", () => show("quit"));
  cancelButton.addEventListener("click", () => show("main"));
  confirmButton.addEventListener("click", () => menu.onQuit());

  return menu;
}
