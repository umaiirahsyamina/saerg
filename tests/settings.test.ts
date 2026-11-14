import { describe, expect, it, vi } from "vitest";

import { DEFAULT_SETTINGS, sanitiseSettings, Settings } from "../src/core/Settings";

/** A stand-in for window.localStorage that keeps values in memory. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

describe("Settings", () => {
  it("starts with the defaults", () => {
    expect(new Settings().values).toEqual(DEFAULT_SETTINGS);
  });

  it("saves changes and loads them again", () => {
    const storage = fakeStorage();
    new Settings(storage).update({ masterVolume: 0.3, subtitles: false });
    expect(new Settings(storage).values).toMatchObject({ masterVolume: 0.3, subtitles: false });
  });

  it("tells subscribers now and on every change", () => {
    const settings = new Settings();
    const listener = vi.fn();
    settings.subscribe(listener);
    settings.update({ mouseSensitivity: 2 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ mouseSensitivity: 2 }));
  });

  it("clamps values to their allowed range", () => {
    const settings = new Settings();
    settings.update({ masterVolume: 5, voiceVolume: -1, mouseSensitivity: 100 });
    expect(settings.values).toMatchObject({ masterVolume: 1, voiceVolume: 0, mouseSensitivity: 3 });
  });

  it("falls back to defaults when saved data is damaged", () => {
    const storage = fakeStorage({ "saerg.settings": "{not json" });
    expect(new Settings(storage).values).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps working when storage refuses to save", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("storage full");
      },
    };
    const settings = new Settings(storage);
    expect(() => settings.update({ masterVolume: 0.5 })).not.toThrow();
    expect(settings.values.masterVolume).toBe(0.5);
  });
});

describe("sanitiseSettings", () => {
  it("replaces wrong types with defaults", () => {
    expect(
      sanitiseSettings({ masterVolume: "loud", subtitles: "yes", subtitleSize: "huge" }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("accepts null and non-objects", () => {
    expect(sanitiseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitiseSettings(42)).toEqual(DEFAULT_SETTINGS);
  });
});
