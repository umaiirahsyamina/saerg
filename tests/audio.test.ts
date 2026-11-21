import { describe, expect, it } from "vitest";

import type { VoiceAudio } from "../src/audio/AudioManager";
import { cardDurations, MIN_CARD_SECONDS, splitSubtitle } from "../src/audio/subtitles";
import { createVoicePlayer, VOICE_IDS } from "../src/audio/VoicePlayer";
import assetsJson from "../src/data/assets.json";
import voiceJson from "../src/data/voice.json";

/** Lets resolved promises run their "then" code. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("cardDurations", () => {
  it("shares the audio's length out by the number of characters", () => {
    const durations = cardDurations(["a".repeat(60), "b".repeat(30)], 9);
    expect(durations[0]).toBeCloseTo(6);
    expect(durations[1]).toBeCloseTo(3);
  });

  it("gives every card at least 2 seconds", () => {
    expect(cardDurations(["Haha, so serious ah."], 1.2)).toEqual([MIN_CARD_SECONDS]);
    expect(cardDurations(["a".repeat(80), "b".repeat(4)], 6)[1]).toBe(MIN_CARD_SECONDS);
  });

  it("copes with empty cards and a broken length", () => {
    expect(cardDurations([""], 5)).toEqual([MIN_CARD_SECONDS]);
    expect(cardDurations(["Okay."], -3)).toEqual([MIN_CARD_SECONDS]);
  });
});

/** A stand-in for the AudioManager that remembers what it was asked to do. */
function fakeAudio(lengthSeconds: number | null, enabled = true) {
  const played: string[] = [];
  let stops = 0;
  const audio: VoiceAudio = {
    enabled,
    playVoice: async (file, isStale) => {
      await flush(); // like a download
      if (isStale() || lengthSeconds === null) return null;
      played.push(file);
      return lengthSeconds;
    },
    stopVoice: () => void stops++,
  };
  return { audio, played, stops: () => stops };
}

/** Records subtitle cards and every wait, and finishes waits at once. */
function harness(lengthSeconds: number | null, enabled = true) {
  const { audio, played, stops } = fakeAudio(lengthSeconds, enabled);
  const shown: { speaker: string; text: string }[] = [];
  const waits: number[] = [];
  let hidden = 0;
  const player = createVoicePlayer({
    audio,
    subtitles: {
      show: (speaker, text) => shown.push({ speaker, text }),
      hide: () => void hidden++,
    },
    wait: (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  });
  return { player, played, stops, shown, waits, hidden: () => hidden };
}

describe("VoicePlayer", () => {
  it("plays the file from voice.json and shows its subtitle with the speaker", async () => {
    const play = harness(4);
    await play.player.play("DAN_02");
    expect(play.played).toEqual(["DAN_02.mp3"]);
    expect(play.shown).toEqual([
      { speaker: "Daniel", text: "Crazy drill, right? Every year they do this." },
    ]);
    expect(play.waits).toEqual([4000]); // the card stays up for the whole recording
    expect(play.hidden()).toBe(1);
  });

  it("splits a long line into cards and times them to the recording", async () => {
    const play = harness(8);
    await play.player.play("RAH_02");
    expect(play.shown.map((card) => card.text)).toEqual(
      splitSubtitle(voiceJson.lines.RAH_02.subtitle),
    );
    expect(play.shown).toHaveLength(2);
    const total = play.waits.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBeCloseTo(8000);
  });

  it("still shows the subtitle, for an estimated time, when the file cannot play", async () => {
    const play = harness(null);
    await play.player.play("COU_06");
    expect(play.shown).toEqual([{ speaker: "Courier", text: "Thanks ah, you're a lifesaver!" }]);
    expect(play.waits[0]).toBeGreaterThanOrEqual(2000);
  });

  it("does not touch the audio when sound is switched off (fast debug mode)", async () => {
    const play = harness(5, false);
    await play.player.play("AIN_01");
    expect(play.played).toEqual([]);
    expect(play.shown.length).toBeGreaterThan(0);
  });

  it("stop() silences the line and a stopped line shows no more cards", async () => {
    const play = harness(4);
    const playing = play.player.play("BNK_02");
    play.player.stop(); // stopped while the file is still "downloading"
    await playing;
    expect(play.played).toEqual([]);
    expect(play.shown).toEqual([]);
    expect(play.stops()).toBe(1);
  });

  it("a new line replaces the one that is playing", async () => {
    const play = harness(3);
    const first = play.player.play("DAN_01");
    const second = play.player.play("DAN_04");
    await Promise.all([first, second]);
    expect(play.played).toEqual(["DAN_04.mp3"]);
    expect(play.shown.map((card) => card.speaker + ": " + card.text)).toEqual([
      "Daniel: Oh, sorry, sorry. Old habit.",
    ]);
  });

  it("ignores an unknown voice ID", async () => {
    const play = harness(3);
    await play.player.play("NOPE_99");
    expect(play.played).toEqual([]);
    expect(play.shown).toEqual([]);
  });

  it("knows all 33 voice lines from the specification", () => {
    expect(VOICE_IDS).toHaveLength(33);
  });
});

describe("assets.json: sound effects", () => {
  const sfx = assetsJson.audio.sfx as Record<string, string | null>;
  const files = new Set(Object.keys(import.meta.glob("../public/assets/audio/**/*")));

  it("lists every logical sound effect from the specification", () => {
    expect(Object.keys(sfx).sort()).toEqual(
      [
        "alarm",
        "breach",
        "door_beep",
        "office_ambience",
        "phone_ring",
        "ping",
        "ransomware",
        "success",
      ].sort(),
    );
  });

  it("points every mapped sound effect at a file that exists", () => {
    for (const [name, file] of Object.entries(sfx)) {
      if (file) {
        expect(files.has(`../public/${assetsJson.audio.sfxPath}${file}`), name).toBe(true);
      }
    }
  });

  it("maps the four sound files supplied so far", () => {
    expect(sfx).toMatchObject({
      alarm: "lockdown_alarm.mp3",
      ping: "notification_ping.mp3",
      phone_ring: "phone_ring.mp3",
      door_beep: "keypad_doorbeep.mp3",
    });
  });

  it("keeps the voice files where voice.json and assets.json expect them", () => {
    for (const [id, line] of Object.entries(voiceJson.lines)) {
      expect(files.has(`../public/${assetsJson.audio.voicePath}${line.file}`), id).toBe(true);
    }
  });
});
