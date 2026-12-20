/**
 * device.ts — can this device play the game?
 *
 * The game needs a keyboard and a mouse (or trackpad): WASD to walk, the mouse
 * to look around, and keys such as E, I and H (CLAUDE.md Section 6, Controls).
 * Phones and tablets have neither, so they get a "please use a laptop" message
 * instead of a game they cannot control (mobile is out of scope, Section 13).
 *
 * The test asks the browser whether ANY pointer is precise and can hover
 * (a mouse or trackpad). That keeps touchscreen laptops, and tablets with a
 * mouse or trackpad attached, playable. Pure logic, unit-tested.
 */

export interface DeviceInfo {
  /** matchMedia("(any-pointer: fine)"), or undefined if the browser cannot tell. */
  hasFinePointer?: boolean;
  /** matchMedia("(any-hover: hover)"), or undefined if the browser cannot tell. */
  canHover?: boolean;
  userAgent: string;
}

/** Phones and tablets, for browsers too old to answer the media queries. */
const MOBILE_USER_AGENT = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry|Opera Mini/i;

/** True when the device has no mouse or trackpad: a phone or tablet. */
export function isTouchOnlyDevice(device: DeviceInfo): boolean {
  if (device.hasFinePointer !== undefined && device.canHover !== undefined) {
    return !(device.hasFinePointer && device.canHover);
  }
  return MOBILE_USER_AGENT.test(device.userAgent);
}

/** Reads the current browser's answers (used by main.ts). */
export function currentDevice(): DeviceInfo {
  const query = (media: string): boolean | undefined =>
    typeof window.matchMedia === "function" ? window.matchMedia(media).matches : undefined;
  return {
    hasFinePointer: query("(any-pointer: fine)"),
    canHover: query("(any-hover: hover)"),
    userAgent: navigator.userAgent,
  };
}
