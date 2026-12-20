/**
 * The "please use a laptop" check: phones and tablets have no mouse or keyboard,
 * so the game asks for a laptop or desktop instead of starting.
 */
import { describe, expect, it } from "vitest";

import { isTouchOnlyDevice } from "../src/core/device";

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36";
const PHONE_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

describe("isTouchOnlyDevice", () => {
  it("lets laptops and desktops play, touchscreen laptops too (mouse or trackpad)", () => {
    expect(isTouchOnlyDevice({ hasFinePointer: true, canHover: true, userAgent: DESKTOP_UA })).toBe(
      false,
    );
  });

  it("lets a tablet with a trackpad attached play, whatever its browser name says", () => {
    expect(isTouchOnlyDevice({ hasFinePointer: true, canHover: true, userAgent: IPAD_UA })).toBe(
      false,
    );
  });

  it("stops phones and tablets that only have a touchscreen", () => {
    expect(isTouchOnlyDevice({ hasFinePointer: false, canHover: false, userAgent: PHONE_UA })).toBe(
      true,
    );
    expect(isTouchOnlyDevice({ hasFinePointer: false, canHover: false, userAgent: IPAD_UA })).toBe(
      true,
    );
  });

  it("stops a precise pointer that cannot hover (a stylus-only tablet)", () => {
    expect(isTouchOnlyDevice({ hasFinePointer: true, canHover: false, userAgent: IPAD_UA })).toBe(
      true,
    );
  });

  it("falls back to the browser name when the browser cannot answer", () => {
    expect(isTouchOnlyDevice({ userAgent: PHONE_UA })).toBe(true);
    expect(isTouchOnlyDevice({ userAgent: DESKTOP_UA })).toBe(false);
  });
});
