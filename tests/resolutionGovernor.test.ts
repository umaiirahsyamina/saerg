import { describe, expect, it } from "vitest";

import { ResolutionGovernor } from "../src/world/ResolutionGovernor";

/** Feeds the governor a steady frame rate for a number of seconds, one second at a time. */
function run(governor: ResolutionGovernor, fps: number, seconds: number): (number | null)[] {
  return Array.from({ length: seconds }, () => governor.update(fps, 1));
}

describe("ResolutionGovernor", () => {
  it("starts at full resolution", () => {
    expect(new ResolutionGovernor().scalingLevel).toBe(1);
  });

  it("leaves a smooth game alone", () => {
    const governor = new ResolutionGovernor();
    expect(run(governor, 45, 30).every((change) => change === null)).toBe(true);
    expect(governor.scalingLevel).toBe(1);
  });

  it("lowers the resolution after 3 seconds below 30 fps", () => {
    const governor = new ResolutionGovernor();
    expect(run(governor, 22, 2)).toEqual([null, null]);
    expect(governor.update(22, 1)).toBe(1.25);
  });

  it("ignores a short dip", () => {
    const governor = new ResolutionGovernor();
    run(governor, 20, 2);
    run(governor, 40, 1); // the dip is over
    run(governor, 20, 2);
    expect(governor.scalingLevel).toBe(1);
  });

  it("keeps stepping down while it is still too slow, but never below half resolution", () => {
    const governor = new ResolutionGovernor();
    run(governor, 10, 60);
    expect(governor.scalingLevel).toBe(2);
  });

  it("raises the resolution again after 6 seconds of headroom", () => {
    const governor = new ResolutionGovernor();
    run(governor, 20, 6); // two steps down
    expect(governor.scalingLevel).toBe(1.5);
    run(governor, 60, 6);
    expect(governor.scalingLevel).toBe(1.25);
    run(governor, 60, 6);
    expect(governor.scalingLevel).toBe(1);
    run(governor, 60, 60);
    expect(governor.scalingLevel).toBe(1); // never above full resolution
  });

  it("ignores impossible readings", () => {
    const governor = new ResolutionGovernor();
    expect(governor.update(Number.NaN, 1)).toBeNull();
    expect(governor.update(0, 10)).toBeNull();
    expect(governor.update(10, 0)).toBeNull();
    expect(governor.scalingLevel).toBe(1);
  });
});
