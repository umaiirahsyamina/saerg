/**
 * AudioManager.ts — all sound in the game goes through here (CLAUDE.md Section 10).
 *
 * It uses the browser's Web Audio API. Every sound is routed through volume
 * controls ("gain nodes") like a small mixing desk:
 *
 *     voice lines ──► voice volume ──┐
 *                                    ├──► master volume ──► speakers
 *     sound effects, PA chime ───────┘
 *
 *  - Browsers block sound until the player has clicked or pressed a key, so
 *    the audio starts "suspended" and `unlock()` is called on the consent
 *    button (and, as a fallback, on the first click or key press anywhere).
 *  - Files are downloaded and decoded once, then reused.
 *  - A missing or broken file is never fatal: a warning is logged once and the
 *    sound is skipped (the subtitle still shows for an estimated time).
 *  - `pause()` freezes every sound at once (pause menu); `resume()` continues.
 */

/** Logical sound-effect names from CLAUDE.md Section 10. */
export type SfxName =
  | "alarm"
  | "ping"
  | "phone_ring"
  | "door_beep"
  | "ransomware"
  | "office_ambience"
  | "success"
  | "breach";

export interface AudioPaths {
  /** Folder of the voice files, e.g. "assets/audio/voice/". */
  voice: string;
  /** Folder of the sound-effect files. */
  sfx: string;
}

/** The part of the AudioManager the voice player needs (lets the tests use a fake). */
export interface VoiceAudio {
  /** False when sound is switched off (no Web Audio, or fast debug mode). */
  readonly enabled: boolean;
  /**
   * Starts a voice file.
   * @param isStale checked after the download; if it returns true the line is not started.
   * @returns the length of the line in seconds, or null if it could not be played.
   */
  playVoice(file: string, isStale: () => boolean): Promise<number | null>;
  stopVoice(): void;
}

export class AudioManager implements VoiceAudio {
  /** Set to false to keep everything silent (fast debug mode). */
  enabled = true;

  private readonly context: AudioContext | null;
  private readonly master: GainNode | null = null;
  private readonly voiceBus: GainNode | null = null;
  private readonly sfxBus: GainNode | null = null;

  /** Decoded files by URL. A null result means the file is missing or broken. */
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  /** Logical names and URLs already warned about, so the console is not flooded. */
  private readonly warned = new Set<string>();
  /** The voice line playing now. Only one line plays at a time. */
  private voiceSource: AudioBufferSourceNode | null = null;
  /** Looping sounds (phone ringing, office ambience) by name. */
  private readonly loops = new Map<string, AudioBufferSourceNode>();
  /** True while the pause menu is open: unlocking must not restart the sound. */
  private paused = false;

  constructor(
    private readonly baseUrl: string,
    private readonly paths: AudioPaths,
    /** Logical name → file name. A null or missing entry means "no file yet". */
    private readonly sfxFiles: Partial<Record<SfxName, string | null>>,
  ) {
    let context: AudioContext | null = null;
    try {
      context = new AudioContext();
    } catch (error) {
      console.warn("[SAERG] Web Audio is not available. The game will be silent.", error);
    }
    this.context = context;
    if (context) {
      this.master = context.createGain();
      this.voiceBus = context.createGain();
      this.sfxBus = context.createGain();
      this.voiceBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(context.destination);
    } else {
      this.enabled = false;
    }
  }

  // ------------------------------------------------------------- set-up

  /** Allows sound to play. Call from a click or key press (browsers require one). */
  unlock(): void {
    if (this.context && this.context.state === "suspended" && !this.paused) {
      void this.context.resume().catch(() => {});
    }
  }

  /** True once the browser lets sound play. */
  get isUnlocked(): boolean {
    return this.context?.state === "running";
  }

  /** Applies the Settings menu. Both values are 0 to 1. */
  setVolumes(master: number, voice: number): void {
    if (this.context && this.master && this.voiceBus) {
      // setTargetAtTime glides to the new value, which avoids clicks while dragging a slider.
      this.master.gain.setTargetAtTime(master, this.context.currentTime, 0.02);
      this.voiceBus.gain.setTargetAtTime(voice, this.context.currentTime, 0.02);
    }
  }

  /** Freezes every sound (pause menu). */
  pause(): void {
    this.paused = true;
    if (this.context?.state === "running") {
      void this.context.suspend();
    }
  }

  /** Continues every sound where it stopped. */
  resume(): void {
    this.paused = false;
    this.unlock();
  }

  /** Starts downloading files in the background so they are ready when needed. */
  preloadVoices(files: string[]): void {
    files.forEach((file) => void this.load(this.paths.voice + file));
  }

  // -------------------------------------------------------------- voice

  async playVoice(file: string, isStale: () => boolean): Promise<number | null> {
    if (!this.enabled || !this.context || !this.voiceBus) {
      return null;
    }
    const buffer = await this.load(this.paths.voice + file);
    if (!buffer || isStale()) {
      return null;
    }
    this.stopVoice();
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.voiceBus);
    source.start();
    this.voiceSource = source;
    return buffer.duration;
  }

  stopVoice(): void {
    if (this.voiceSource) {
      try {
        this.voiceSource.stop();
      } catch {
        // Already finished: nothing to stop.
      }
      this.voiceSource.disconnect();
      this.voiceSource = null;
    }
  }

  /** Length of a voice file in seconds, or null if it is missing (debug panel check). */
  async voiceDuration(file: string): Promise<number | null> {
    const buffer = await this.load(this.paths.voice + file);
    return buffer ? buffer.duration : null;
  }

  // ------------------------------------------------------ sound effects

  /**
   * Plays a sound effect once, or keeps repeating it with `loop: true`
   * (until `stopSfx`). A sound without a file is skipped with one warning.
   */
  playSfx(name: SfxName, options: { loop?: boolean } = {}): void {
    if (!this.enabled || !this.context || !this.sfxBus) {
      return;
    }
    const file = this.sfxFiles[name];
    if (!file) {
      this.warnOnce(name, `[SAERG] No file for sound effect "${name}". It is skipped.`);
      return;
    }
    if (options.loop && this.loops.has(name)) {
      return; // already playing
    }
    // Reserve the loop slot at once, so a second call during the download is ignored.
    if (options.loop) {
      this.loops.set(name, null as unknown as AudioBufferSourceNode);
    }
    void this.load(this.paths.sfx + file).then((buffer) => {
      const stillWanted = !options.loop || this.loops.has(name);
      if (!buffer || !this.context || !this.sfxBus || !stillWanted) {
        if (options.loop) this.loops.delete(name);
        return;
      }
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = Boolean(options.loop);
      source.connect(this.sfxBus);
      source.start();
      if (options.loop) {
        this.loops.set(name, source);
      }
    });
  }

  /** Stops a looping sound effect. */
  stopSfx(name: SfxName): void {
    const source = this.loops.get(name);
    this.loops.delete(name);
    if (source) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      source.disconnect();
    }
  }

  /** Stops every looping sound (phone ringing, ambience). Voice lines are left alone. */
  stopLoops(): void {
    [...this.loops.keys()].forEach((name) => this.stopSfx(name as SfxName));
  }

  /**
   * The short chime before a PA announcement. There is no file for it, so it
   * is made on the spot: two soft sine tones, high then low, like an office
   * public-address system.
   */
  chime(): void {
    if (!this.enabled || !this.context || !this.sfxBus) {
      return;
    }
    const start = this.context.currentTime + 0.02;
    const tones = [
      { frequency: 880, at: 0 },
      { frequency: 659, at: 0.28 },
    ];
    for (const tone of tones) {
      const oscillator = this.context.createOscillator();
      const envelope = this.context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = tone.frequency;
      // Fade in quickly and out slowly, so the tone sounds like a bell, not a beep.
      envelope.gain.setValueAtTime(0, start + tone.at);
      envelope.gain.linearRampToValueAtTime(0.25, start + tone.at + 0.02);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + tone.at + 0.6);
      oscillator.connect(envelope);
      envelope.connect(this.sfxBus);
      oscillator.start(start + tone.at);
      oscillator.stop(start + tone.at + 0.65);
    }
  }

  // ------------------------------------------------------------- helpers

  /** Downloads and decodes a file once. Resolves to null (with a warning) if it fails. */
  private load(path: string): Promise<AudioBuffer | null> {
    const url = this.baseUrl + encodeURI(path);
    let pending = this.buffers.get(url);
    if (!pending) {
      pending = this.decode(url);
      this.buffers.set(url, pending);
    }
    return pending;
  }

  private async decode(url: string): Promise<AudioBuffer | null> {
    if (!this.context) {
      return null;
    }
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await this.context.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      this.warnOnce(url, `[SAERG] Sound file ${url} could not be loaded. It is skipped.`, error);
      return null;
    }
  }

  private warnOnce(key: string, message: string, detail?: unknown): void {
    if (!this.warned.has(key)) {
      this.warned.add(key);
      console.warn(message, detail ?? "");
    }
  }
}
