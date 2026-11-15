/**
 * subtitleBar.ts — the subtitle card at the bottom of the screen
 * (CLAUDE.md Section 10): speaker name in amber, then the line.
 *
 * It follows the Settings menu: subtitles can be switched off and their size changed.
 */
import type { SubtitleDisplay } from "../audio/VoicePlayer";
import type { Settings } from "../core/Settings";
import { el } from "./dom";

export function createSubtitleBar(uiRoot: HTMLElement, settings: Settings): SubtitleDisplay {
  const bar = el("div", "subtitle-bar");
  // "status" makes screen readers read each new line without interrupting.
  bar.setAttribute("role", "status");
  const speaker = el("span", "subtitle-speaker");
  const line = el("span", "subtitle-text");
  bar.append(speaker, line);
  bar.hidden = true;
  uiRoot.append(bar);

  let enabled = true;
  let showing = false;

  settings.subscribe((values) => {
    enabled = values.subtitles;
    bar.dataset.size = values.subtitleSize;
    bar.hidden = !(enabled && showing);
  });

  return {
    show(speakerName: string, text: string): void {
      speaker.textContent = speakerName;
      line.textContent = text;
      showing = true;
      bar.hidden = !enabled;
    },
    hide(): void {
      showing = false;
      bar.hidden = true;
    },
  };
}
