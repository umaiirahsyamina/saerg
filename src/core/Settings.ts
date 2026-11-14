/**
 * Settings.ts — the options in the pause menu (CLAUDE.md Section 8.9):
 * master volume, voice volume, mouse sensitivity, subtitles on/off, subtitle size.
 *
 * Settings are saved in the browser (localStorage) so they survive a refresh.
 * The storage is passed in, which lets the unit tests use a fake one.
 */
export interface SettingsValues {
  /** 0 to 1. */
  masterVolume: number;
  /** 0 to 1. */
  voiceVolume: number;
  /** Multiplier for mouse look. 1 is the default speed. */
  mouseSensitivity: number;
  subtitles: boolean;
  subtitleSize: "small" | "medium" | "large";
}

export const DEFAULT_SETTINGS: SettingsValues = {
  masterVolume: 0.8,
  voiceVolume: 1,
  mouseSensitivity: 1,
  subtitles: true,
  subtitleSize: "medium",
};

/** Allowed range for mouse sensitivity. */
export const MOUSE_SENSITIVITY_RANGE = { min: 0.2, max: 3 };

const STORAGE_KEY = "saerg.settings";
const SUBTITLE_SIZES = ["small", "medium", "large"];

/** The two storage functions we need. `window.localStorage` fits this shape. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

/** Turns anything (old saved data, damaged data) into valid settings. */
export function sanitiseSettings(raw: unknown): SettingsValues {
  const input = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const defaults = DEFAULT_SETTINGS;
  return {
    masterVolume: clamp(input.masterVolume, 0, 1, defaults.masterVolume),
    voiceVolume: clamp(input.voiceVolume, 0, 1, defaults.voiceVolume),
    mouseSensitivity: clamp(
      input.mouseSensitivity,
      MOUSE_SENSITIVITY_RANGE.min,
      MOUSE_SENSITIVITY_RANGE.max,
      defaults.mouseSensitivity,
    ),
    subtitles: typeof input.subtitles === "boolean" ? input.subtitles : defaults.subtitles,
    subtitleSize: SUBTITLE_SIZES.includes(input.subtitleSize as string)
      ? (input.subtitleSize as SettingsValues["subtitleSize"])
      : defaults.subtitleSize,
  };
}

export class Settings {
  private current: SettingsValues;
  private readonly listeners = new Set<(values: SettingsValues) => void>();

  /** @param storage where to save; pass nothing to keep settings in memory only. */
  constructor(private readonly storage?: SettingsStorage) {
    this.current = this.load();
  }

  get values(): SettingsValues {
    return { ...this.current };
  }

  /** Change one or more settings, save them and tell the listeners. */
  update(changes: Partial<SettingsValues>): void {
    this.current = sanitiseSettings({ ...this.current, ...changes });
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Storage can be full or blocked (private browsing). The game still works.
    }
    this.listeners.forEach((listener) => listener(this.values));
  }

  /** Be told now, and again whenever a setting changes. */
  subscribe(listener: (values: SettingsValues) => void): void {
    this.listeners.add(listener);
    listener(this.values);
  }

  private load(): SettingsValues {
    try {
      return sanitiseSettings(JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? "null"));
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
}
