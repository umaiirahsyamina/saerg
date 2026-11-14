import { describe, expect, it, vi } from "vitest";

import { LoadProgress } from "../src/world/LoadProgress";

describe("LoadProgress", () => {
  it("starts at 0 and reaches 1 when every file has finished", () => {
    const progress = new LoadProgress(["a", "b"]);
    expect(progress.overall()).toBe(0);
    progress.finish("a");
    expect(progress.overall()).toBe(0.5);
    progress.finish("b");
    expect(progress.overall()).toBe(1);
  });

  it("counts a partly downloaded file by its fraction", () => {
    const progress = new LoadProgress(["a", "b"]);
    progress.report("a", 50, 100);
    expect(progress.overall()).toBe(0.25);
  });

  it("never moves backwards", () => {
    const progress = new LoadProgress(["a"]);
    progress.report("a", 80, 100);
    progress.report("a", 20, 100);
    expect(progress.overall()).toBe(0.8);
  });

  it("ignores unknown files and impossible totals", () => {
    const progress = new LoadProgress(["a"]);
    progress.report("other", 10, 10);
    progress.report("a", 10, 0);
    expect(progress.overall()).toBe(0);
  });

  it("clamps a file that reports more bytes than its total", () => {
    const progress = new LoadProgress(["a"]);
    progress.report("a", 150, 100);
    expect(progress.overall()).toBe(1);
  });

  it("is complete straight away when there is nothing to load", () => {
    expect(new LoadProgress([]).overall()).toBe(1);
  });

  it("tells the listener about every change", () => {
    const onChange = vi.fn();
    const progress = new LoadProgress(["a", "b"], onChange);
    progress.report("a", 1, 2);
    progress.finish("b");
    expect(onChange).toHaveBeenNthCalledWith(1, 0.25);
    expect(onChange).toHaveBeenNthCalledWith(2, 0.75);
  });
});
