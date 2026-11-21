/**
 * VoicePlayer.ts — plays a voice line by its ID from voice.json, with subtitles
 * (CLAUDE.md Section 10).
 *
 *  1. The line's subtitle is split into cards (at most 2 lines of about 42
 *     characters, broken at sentence ends).
 *  2. The audio file starts.
 *  3. The cards are shown one after another. The audio's length is shared out
 *     between them by their number of characters, and every card stays up for
 *     at least 2 seconds.
 *
 * If the audio cannot play (file missing, sound switched off, browser has not
 * allowed sound yet) the subtitles still appear, for an estimated speaking time.
 *
 * Timing uses the GAME clock (`wait`), which stops while the game is paused,
 * at the same moment as the audio is frozen. So words and subtitles stay in step.
 */
import voiceJson from "../data/voice.json";
import type { VoicePlayer, WaitFn } from "../scenarios/types";
import type { VoiceAudio } from "./AudioManager";
import { cardDurations, estimateSeconds, splitSubtitle } from "./subtitles";

export interface VoiceLine {
  speaker: string;
  file: string;
  subtitle: string;
}

const lines = voiceJson.lines as Record<string, VoiceLine>;

/** Every voice ID in voice.json, in file order. */
export const VOICE_IDS = Object.keys(lines);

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

export interface VoicePlayerOptions {
  audio: VoiceAudio;
  subtitles: SubtitleDisplay;
  /** Waits in game time. */
  wait: WaitFn;
}

export function createVoicePlayer(options: VoicePlayerOptions): VoicePlayer {
  const { audio, subtitles, wait } = options;
  /** Increased by every play/stop, so an interrupted line knows to stop showing cards. */
  let current = 0;

  return {
    async play(voiceId: string): Promise<void> {
      const mine = ++current;
      const stale = (): boolean => mine !== current;
      const line = getVoiceLine(voiceId);
      if (!line) {
        return;
      }
      const cards = splitSubtitle(line.subtitle);

      // Start the sound (if possible), then time the cards to its length.
      const seconds = audio.enabled ? await audio.playVoice(line.file, stale) : null;
      if (stale()) {
        return;
      }
      const durations =
        seconds !== null ? cardDurations(cards, seconds) : cards.map(estimateSeconds);

      for (let index = 0; index < cards.length; index++) {
        subtitles.show(line.speaker, cards[index]);
        await wait(durations[index] * 1000);
        if (stale()) {
          return; // another line started, or stop() was called
        }
      }
      subtitles.hide();
    },

    stop(): void {
      current += 1;
      audio.stopVoice();
      subtitles.hide();
    },
  };
}
