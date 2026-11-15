import { describe, expect, it, vi } from "vitest";

import { estimateSeconds, splitSubtitle, SUBTITLE_CARD_LENGTH } from "../src/audio/subtitles";
import voiceJson from "../src/data/voice.json";
import { GameClock } from "../src/scenarios/GameClock";

/** Lets resolved promises run their "then" code. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("GameClock", () => {
  it("resolves a wait only after enough game time has passed", async () => {
    const clock = new GameClock();
    const done = vi.fn();
    void clock.wait(1000).then(done);

    clock.update(600);
    await flush();
    expect(done).not.toHaveBeenCalled();

    clock.update(400);
    await flush();
    expect(done).toHaveBeenCalledTimes(1);
    expect(clock.pending).toBe(0);
  });

  it("does not advance while it is not updated (the game is paused)", async () => {
    const clock = new GameClock();
    const done = vi.fn();
    void clock.wait(100).then(done);
    await flush();
    await flush();
    expect(done).not.toHaveBeenCalled();
    expect(clock.pending).toBe(1);
  });

  it("runs several waits independently", async () => {
    const clock = new GameClock();
    const order: string[] = [];
    void clock.wait(300).then(() => order.push("long"));
    void clock.wait(100).then(() => order.push("short"));
    clock.update(150);
    await flush();
    expect(order).toEqual(["short"]);
    clock.update(150);
    await flush();
    expect(order).toEqual(["short", "long"]);
  });

  it("scale makes waits shorter (fast debug mode)", async () => {
    const clock = new GameClock();
    clock.scale = 0.1;
    const done = vi.fn();
    void clock.wait(10000).then(done);
    clock.update(1000);
    await flush();
    expect(done).toHaveBeenCalled();
  });

  it("ignores zero or negative time", async () => {
    const clock = new GameClock();
    const done = vi.fn();
    void clock.wait(10).then(done);
    clock.update(0);
    clock.update(-50);
    await flush();
    expect(done).not.toHaveBeenCalled();
  });
});

describe("splitSubtitle", () => {
  it("keeps a short line as one card", () => {
    expect(splitSubtitle("Haha, so serious ah.")).toEqual(["Haha, so serious ah."]);
  });

  it("splits a long line at a sentence break", () => {
    const cards = splitSubtitle(
      "Your IC number has been linked to a money-laundering case. A warrant for your arrest will be issued tonight.",
    );
    expect(cards).toEqual([
      "Your IC number has been linked to a money-laundering case.",
      "A warrant for your arrest will be issued tonight.",
    ]);
  });

  it("puts short sentences together on one card when they fit", () => {
    expect(splitSubtitle("No. If you hang up, the warrant goes through immediately.")).toEqual([
      "No. If you hang up, the warrant goes through immediately.",
    ]);
  });

  it("breaks a single over-long sentence at a comma or a space", () => {
    const cards = splitSubtitle(
      "To protect your savings, we'll move them to a safe government account while the investigation is ongoing.",
    );
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.join(" ")).toBe(
      "To protect your savings, we'll move them to a safe government account while the investigation is ongoing.",
    );
  });

  it("returns nothing for empty text", () => {
    expect(splitSubtitle("   ")).toEqual([]);
  });

  it("fits every voice line of the game into cards of at most 2 lines of 42 characters", () => {
    for (const [id, line] of Object.entries(voiceJson.lines)) {
      const cards = splitSubtitle(line.subtitle);
      expect(cards.length, id).toBeGreaterThan(0);
      for (const card of cards) {
        expect(card.length, `${id}: "${card}"`).toBeLessThanOrEqual(SUBTITLE_CARD_LENGTH);
      }
      // Nothing may be lost or reordered by the split.
      expect(cards.join(" "), id).toBe(line.subtitle);
    }
  });
});

describe("estimateSeconds", () => {
  it("shows every card for at least 2 seconds", () => {
    expect(estimateSeconds("Okay.")).toBe(2);
  });

  it("gives longer cards more time", () => {
    const long = estimateSeconds(
      "Hello, this is Inspector Rahman from Bukit Aman, Commercial Crime Investigation Department.",
    );
    expect(long).toBeGreaterThan(4);
  });
});
