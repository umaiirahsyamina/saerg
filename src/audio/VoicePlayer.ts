/**
 * VoicePlayer.ts — plays a voice line by its ID from voice.json.
 *
 * Milestone 4 version: SUBTITLES ONLY. Each line is shown as one or more
 * subtitle cards for an estimated speaking time. Milestone 6 adds the real
 * audio behind the same `play` / `stop` interface, so nothing else changes.
 */
import voiceJson from "../data/voice.json";
import type { VoicePlayer, WaitFn } from "../scenarios/types";
import { estimateSeconds, splitSubtitle } from "./subtitles";

interface VoiceLine {
  speaker: string;
  file: string;
  subtitle: string;
}

const lines = voiceJson.lines as Record<string, VoiceLine>;

/** Looks up a voice line, or undefined (with a console warning) if the ID is unknown. */
export function getVoiceLine(voiceId: string): VoiceLine | undefined {
  const line = lines[voiceId];
  if (!line) {
    console.warn(`[SAERG] Unknown voice line "${voiceId}".`);
  }
  return line;
}

/** Where subtitle cards are drawn. */
export interface SubtitleDisplay {
  show(speaker: string, text: string): void;
  hide(): void;
}

export function createSubtitleVoicePlayer(subtitles: SubtitleDisplay, wait: WaitFn): VoicePlayer {
  /** Increased by every play/stop, so an interrupted line knows to stop showing cards. */
  let current = 0;

  return {
    async play(voiceId: string): Promise<void> {
      const mine = ++current;
      const line = getVoiceLine(voiceId);
      if (!line) {
        return;
      }
      for (const card of splitSubtitle(line.subtitle)) {
        subtitles.show(line.speaker, card);
        await wait(estimateSeconds(card) * 1000);
        if (mine !== current) {
          return; // another line started, or stop() was called
        }
      }
      subtitles.hide();
    },
    stop(): void {
      current += 1;
      subtitles.hide();
    },
  };
}
