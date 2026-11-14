import { describe, expect, it, vi } from "vitest";

import { formatTime, Timer, type TimerCallbacks } from "../src/core/Timer";

const TWENTY_MINUTES = 1200;
const THREE_MINUTES = 180;

function makeTimer(callbacks: TimerCallbacks = {}): Timer {
  return new Timer(TWENTY_MINUTES, THREE_MINUTES, callbacks);
}

describe("Timer: counting down", () => {
  it("starts at 20:00 and does not move until started", () => {
    const timer = makeTimer();
    timer.tick(30);
    expect(timer.timeLeft).toBe(1200);
    expect(timer.isStarted).toBe(false);
  });

  it("counts down once started", () => {
    const timer = makeTimer();
    timer.start();
    timer.tick(1.5);
    timer.tick(0.5);
    expect(timer.timeLeft).toBe(1198);
    expect(timer.timeUsed).toBe(2);
  });

  it("never goes below zero", () => {
    const timer = makeTimer();
    timer.start();
    timer.tick(5000);
    expect(timer.timeLeft).toBe(0);
  });

  it("ignores negative or zero ticks", () => {
    const timer = makeTimer();
    timer.start();
    timer.tick(-5);
    timer.tick(0);
    expect(timer.timeLeft).toBe(1200);
  });
});

describe("Timer: pausing", () => {
  it("does not count down while paused", () => {
    const timer = makeTimer();
    timer.start();
    timer.pause("menu");
    timer.tick(10);
    expect(timer.timeLeft).toBe(1200);
    timer.resume("menu");
    timer.tick(10);
    expect(timer.timeLeft).toBe(1190);
  });

  it("stays paused until every pause reason is cleared", () => {
    const timer = makeTimer();
    timer.start();
    timer.pause("menu");
    timer.pause("sequence"); // e.g. the pause menu opened during a debrief
    timer.resume("menu");
    timer.tick(10);
    expect(timer.isPaused).toBe(true);
    expect(timer.timeLeft).toBe(1200);
    timer.resume("sequence");
    timer.tick(10);
    expect(timer.timeLeft).toBe(1190);
  });

  it("still applies a penalty while paused (the breach -60 s rule)", () => {
    const timer = makeTimer();
    timer.start();
    timer.pause("sequence");
    timer.penalise(60);
    expect(timer.timeLeft).toBe(1140);
  });

  it("does not apply a penalty before the timer has started", () => {
    const timer = makeTimer();
    timer.penalise(60);
    expect(timer.timeLeft).toBe(1200);
  });
});

describe("Timer: the 3:00 warning", () => {
  it("fires once when the countdown reaches 3:00", () => {
    const onWarning = vi.fn();
    const timer = makeTimer({ onWarning });
    timer.start();
    timer.tick(1019);
    expect(onWarning).not.toHaveBeenCalled();
    timer.tick(1); // exactly 3:00 left
    expect(onWarning).toHaveBeenCalledTimes(1);
    timer.tick(60);
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it("fires when a penalty jumps over the 3:00 mark", () => {
    const onWarning = vi.fn();
    const timer = makeTimer({ onWarning });
    timer.start();
    timer.tick(1000); // 3:20 left
    timer.penalise(60); // 2:20 left
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it("is low (red) only once the display shows under 3:00", () => {
    const timer = makeTimer();
    timer.start();
    timer.tick(1020); // 3:00 exactly
    expect(timer.isLow).toBe(false);
    timer.tick(0.5); // display still shows 03:00
    expect(timer.isLow).toBe(false);
    timer.tick(0.5); // 02:59
    expect(timer.isLow).toBe(true);
  });
});

describe("Timer: reaching 00:00", () => {
  it("reports expiry once and stops", () => {
    const onExpire = vi.fn();
    const timer = makeTimer({ onExpire });
    timer.start();
    timer.tick(1200);
    timer.tick(10);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(timer.isExpired).toBe(true);
    expect(timer.isStarted).toBe(false);
  });

  it("expires when a penalty takes the last seconds, even while paused", () => {
    const onExpire = vi.fn();
    const timer = makeTimer({ onExpire });
    timer.start();
    timer.tick(1170); // 0:30 left
    timer.pause("sequence");
    timer.penalise(60);
    expect(timer.timeLeft).toBe(0);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("does not also fire the 3:00 warning when it expires in one jump", () => {
    const onWarning = vi.fn();
    const timer = makeTimer({ onWarning });
    timer.start();
    timer.tick(2000);
    expect(onWarning).not.toHaveBeenCalled();
  });
});

describe("Timer: debug setTimeLeft", () => {
  it("sets the time and re-arms the warning", () => {
    const onWarning = vi.fn();
    const timer = makeTimer({ onWarning });
    timer.start();
    timer.setTimeLeft(170);
    expect(onWarning).toHaveBeenCalledTimes(0); // set below the mark: no late warning
    timer.setTimeLeft(185);
    timer.tick(10);
    expect(onWarning).toHaveBeenCalledTimes(1);
  });

  it("clamps to the allowed range", () => {
    const timer = makeTimer();
    timer.setTimeLeft(99999);
    expect(timer.timeLeft).toBe(1200);
    timer.setTimeLeft(-5);
    expect(timer.timeLeft).toBe(0);
  });
});

describe("formatTime", () => {
  it("formats minutes and seconds with leading zeros", () => {
    expect(formatTime(1200)).toBe("20:00");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(0)).toBe("00:00");
  });

  it("rounds a part-second up, like a countdown clock", () => {
    expect(formatTime(179.2)).toBe("03:00");
    expect(formatTime(0.1)).toBe("00:01");
  });

  it("never shows a negative time", () => {
    expect(formatTime(-3)).toBe("00:00");
  });
});
