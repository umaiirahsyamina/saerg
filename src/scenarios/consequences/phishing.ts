/**
 * consequences/phishing.ts — Scenario 1, "Your account was taken over" (2D only).
 *
 *   passwordFlies     a card with your email and hidden password flies from the
 *                     login page to an "unknown device"
 *   inboxSpread       the phishing email is copied to colleagues; a counter runs to 40
 *   accountTakenOver  the screen glitches; "Password changed", you are signed out
 */
import { el } from "../../ui/dom";
import type { BeatDef } from "./beats";
import { ease, fadeIn, mix, parts, type ConsequenceScene, type SceneContext } from "./scene";

/** How many envelope icons the colleagues' grid shows (one per colleague). */
const GRID_SIZE = 40;

function passwordFlies(beat: BeatDef, ctx: SceneContext): Promise<void> {
  // detail: "fake site|where it goes", e.g. "nexora-staff-login.co|Unknown device".
  const [site, device] = parts(beat.detail);
  const row = el("div", "cq-row cq-spread");
  row.append(el("div", "cq-box cq-mono", site ?? ""), el("div", "cq-box is-danger", device ?? ""));

  // The "packet" with the stolen login: it travels across the stage.
  const packet = el("div", "cq-chip");
  packet.append(el("span", "cq-mono", beat.value ?? ""), el("span", "cq-mono", "••••••••"));
  ctx.stage.append(row, packet);

  if (ctx.reducedMotion) {
    packet.style.left = "70%";
    return fadeIn(ctx, packet, beat.ms * 0.6);
  }
  return ctx.animate(beat.ms * 0.8, (t) => {
    packet.style.left = `${mix(10, 70, ease(t))}%`;
  });
}

function inboxSpread(beat: BeatDef, ctx: SceneContext): Promise<void> {
  const total = Number(beat.value ?? GRID_SIZE);
  const subject = el("p", "cq-subject cq-mono", beat.detail ?? "");
  const counter = el("p", "cq-counter cq-mono", "0");
  const grid = el("div", "cq-grid");
  const envelopes = Array.from({ length: GRID_SIZE }, () => {
    const envelope = el("span", "cq-envelope");
    grid.append(envelope);
    return envelope;
  });
  ctx.stage.append(subject, counter, grid);

  // One envelope turns red per colleague reached, and the counter follows.
  return ctx.animate(beat.ms * 0.85, (t) => {
    const reached = Math.round(total * t);
    counter.textContent = String(reached);
    envelopes.forEach((envelope, index) => {
      envelope.classList.toggle("is-sent", index < Math.round(GRID_SIZE * t));
    });
  });
}

function accountTakenOver(beat: BeatDef, ctx: SceneContext): Promise<void> {
  const box = el("div", "cq-alert");
  box.append(
    el("p", "cq-alert-title", beat.value ?? ""),
    el("p", "cq-alert-detail", beat.detail ?? ""),
  );
  ctx.stage.append(box);

  if (ctx.reducedMotion) {
    return fadeIn(ctx, box, 800);
  }
  // A "glitch": the stage jumps a few pixels sideways for the first second.
  // It moves the picture but does not flash it, so it is safe for photosensitive players.
  const stage = ctx.stage;
  return ctx
    .animate(1000, (t) => {
      const shift = t < 1 ? Math.round(Math.sin(t * 47) * 4) : 0;
      stage.style.transform = `translateX(${shift}px)`;
    })
    .then(() => {
      stage.style.transform = "";
    });
}

/** Each action name in scenarios.json and the function that draws it. */
const ACTIONS: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
  passwordFlies,
  inboxSpread,
  accountTakenOver,
};

export function createPhishingScene(): ConsequenceScene {
  return {
    play: (beat, ctx) => ACTIONS[beat.action]?.(beat, ctx),
    finish() {
      // Nothing in the 3D world was changed.
    },
  };
}
