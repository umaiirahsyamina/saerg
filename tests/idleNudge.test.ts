import { describe, expect, it, vi } from "vitest";

import { IDLE_NUDGE_SECONDS, IdleNudge } from "../src/core/IdleNudge";

function makeNudge() {
  const onNudge = vi.fn();
  const onClear = vi.fn();
  const nudge = new IdleNudge({ onNudge, onClear });
  return { nudge, onNudge, onClear };
}

describe("IdleNudge", () => {
  it("waits 60 seconds, as Section 6 says", () => {
    expect(IDLE_NUDGE_SECONDS).toBe(60);
  });

  it("nudges once after 60 seconds of no progress", () => {
    const { nudge, onNudge } = makeNudge();
    nudge.setActive(true);
    nudge.tick(59.9);
    expect(onNudge).not.toHaveBeenCalled();
    nudge.tick(0.1);
    expect(onNudge).toHaveBeenCalledTimes(1);
    expect(nudge.isNudging).toBe(true);
    nudge.tick(120);
    expect(onNudge).toHaveBeenCalledTimes(1);
  });

  it("counts nothing while inactive (reading an overlay, paused, outside the lockdown)", () => {
    const { nudge, onNudge } = makeNudge();
    nudge.tick(500);
    expect(onNudge).not.toHaveBeenCalled();
    expect(nudge.idleTime).toBe(0);
  });

  it("progress starts the count again and stops a nudge that is showing", () => {
    const { nudge, onNudge, onClear } = makeNudge();
    nudge.setActive(true);
    nudge.tick(50);
    nudge.progress();
    nudge.tick(50);
    expect(onNudge).not.toHaveBeenCalled();
    nudge.tick(10);
    expect(onNudge).toHaveBeenCalledTimes(1);
    nudge.progress();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(nudge.isNudging).toBe(false);
  });

  it("switching off resets the count and clears the nudge", () => {
    const { nudge, onClear } = makeNudge();
    nudge.setActive(true);
    nudge.tick(60);
    nudge.setActive(false);
    expect(onClear).toHaveBeenCalledTimes(1);
    nudge.setActive(true);
    expect(nudge.idleTime).toBe(0);
  });

  it("does not call onClear when there was no nudge to clear", () => {
    const { nudge, onClear } = makeNudge();
    nudge.setActive(true);
    nudge.tick(10);
    nudge.progress();
    nudge.setActive(false);
    expect(onClear).not.toHaveBeenCalled();
  });

  it("ignores zero or negative time", () => {
    const { nudge } = makeNudge();
    nudge.setActive(true);
    nudge.tick(-5);
    nudge.tick(0);
    expect(nudge.idleTime).toBe(0);
  });
});
