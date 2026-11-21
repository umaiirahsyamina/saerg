import { describe, expect, it } from "vitest";

// The stylesheet as text, so the test always checks the colours the game really uses
// (vite.config.ts lets the tests read this one stylesheet).
import css from "../src/styles/main.css?raw";

/**
 * Contrast check (CLAUDE.md Section 5: text contrast of at least 4.5:1),
 * using the WCAG 2 formula for relative luminance.
 */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r, g, b] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** Reads the colour tokens (--bg, --text, ...) from the :root block of main.css. */
function tokens(): Record<string, string> {
  const root = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const match of root.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) {
    found[match[1]] = match[2];
  }
  return found;
}

describe("colour contrast", () => {
  const colour = tokens();

  it("finds the design colours from Section 5 in the stylesheet", () => {
    expect(colour).toMatchObject({
      bg: "#0f1419",
      panel: "#1a2129",
      text: "#e8ecef",
      "text-muted": "#9aa6b2",
      accent: "#f2a93b",
      good: "#4cc38a",
      danger: "#f0645a",
    });
  });

  const textColours = ["text", "text-muted", "accent", "good", "danger"];
  const backgrounds = ["bg", "panel"];
  for (const foreground of textColours) {
    for (const background of backgrounds) {
      it(`${foreground} text on ${background} is at least 4.5:1`, () => {
        expect(contrast(colour[foreground], colour[background])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  // Colours used outside the token list (see scenarios.css).
  const extras: [string, string, string][] = [
    ["chat reply text", "#e8ecef", "#1f5c4a"],
    ["chat message text", "#e8ecef", "#2c3640"],
    ["chat link", "#6fb1ff", "#2c3640"],
    ["email button text", "#ffffff", "#2d6cdf"],
    ["fake portal text", "#1a2129", "#ffffff"],
    ["fake portal grey text", "#4a5560", "#ffffff"],
  ];
  for (const [name, foreground, background] of extras) {
    it(`${name} is at least 4.5:1`, () => {
      expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
