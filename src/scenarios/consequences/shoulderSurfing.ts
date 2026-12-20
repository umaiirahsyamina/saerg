/**
 * consequences/shoulderSurfing.ts — Scenario 6 (Day 2, the pantry), Daniel has your password.
 *
 *   danielsView   3D: from Daniel's eyes, looking at the laptop; a keyboard drawn
 *                 over the picture lights up each key as you type it (keys stay lit,
 *                 nothing flashes), and the password builds up letter by letter
 *   danielLeaves  3D: a wide view of the pantry; Daniel walks out through the door
 *   newSignIn     the laptop screen shows "New sign-in to your account from another device"
 *
 * value of danielsView: the password he reads; detail: the username on screen.
 */
import { el } from "../../ui/dom";
import type { World } from "../../world/createWorld";
import { AWAY, DANIEL_EYES, MONITOR, TO_THE_CHAIR } from "../hooks/shoulderSurfing";
import type { BeatDef } from "./beats";
import {
  CameraCut,
  fadeIn,
  v3,
  walkAlong,
  type ConsequenceScene,
  type SceneContext,
} from "./scene";

/** A keyboard layout good enough to show which keys were pressed. */
const KEY_ROWS = ["1234567890", "qwertyuiop@", "asdfghjkl", "zxcvbnm."];
/** From the pantry's far corner, seeing the bar and the door. */
const WIDE_FROM = v3(18.3, 1.9, 1.6);
const WIDE_AT = v3(21.5, 1.0, -1.9);
const BEHIND_THE_STOOL = TO_THE_CHAIR[TO_THE_CHAIR.length - 1];

export function createShoulderSurfingScene(world: World | null): ConsequenceScene {
  const daniel = world?.npcs.get("npcDaniel") ?? null;
  const cut = world ? new CameraCut(world.scene) : null;

  function danielsView(beat: BeatDef, ctx: SceneContext): Promise<void> {
    // With the 3D world, draw over his view; without it, in the panel.
    const target = cut ? ctx.screen : ctx.stage;
    if (cut) {
      ctx.setWorldView(true);
      cut.show(DANIEL_EYES, MONITOR, 0.8);
    }
    const password = beat.value ?? "";
    const panel = el("div", "cq-keyboard");
    const readout = el("p", "cq-readout cq-mono");
    const user = el("span", "cq-readout-user", beat.detail ?? "");
    const typed = el("span", "cq-readout-typed", "");
    readout.append(user, typed);
    panel.append(readout);
    const keys = new Map<string, HTMLElement>();
    for (const row of KEY_ROWS) {
      const line = el("div", "cq-key-row");
      for (const letter of row) {
        const key = el("span", "cq-key cq-mono", letter);
        keys.set(letter, key);
        line.append(key);
      }
      panel.append(line);
    }
    target.append(panel);

    // One more letter every so often; each pressed key stays lit.
    return ctx.animate(beat.ms * 0.85, (t) => {
      const count = Math.min(password.length, Math.floor(t * (password.length + 1)));
      typed.textContent = password.slice(0, count);
      for (const letter of password.slice(0, count)) {
        keys.get(letter.toLowerCase())?.classList.add("is-lit");
      }
    });
  }

  async function danielLeaves(beat: BeatDef, ctx: SceneContext): Promise<void> {
    if (!daniel || !cut) {
      ctx.stage.append(el("p", "cq-log", beat.caption));
      return;
    }
    ctx.setWorldView(true);
    cut.show(WIDE_FROM, WIDE_AT, 1.0);
    await walkAlong(ctx, daniel, [BEHIND_THE_STOOL, ...AWAY], beat.ms * 0.8);
    daniel.setVisible(false); // out of the door
  }

  function newSignIn(beat: BeatDef, ctx: SceneContext): Promise<void> {
    ctx.setWorldView(false);
    const screen = el("div", "cq-laptop");
    const card = el("div", "cq-notification");
    card.append(
      el("p", "cq-notification-title", beat.value ?? ""),
      el("p", "cq-label", beat.detail ?? ""),
    );
    screen.append(card);
    ctx.stage.append(screen);
    if (ctx.reducedMotion) {
      return fadeIn(ctx, card, 500);
    }
    return ctx.animate(500, (t) => {
      card.style.opacity = String(t);
      card.style.transform = `translateY(${Math.round((1 - t) * -16)}px)`;
    });
  }

  const actions: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
    danielsView,
    danielLeaves,
    newSignIn,
  };

  return {
    play: (beat, ctx) => actions[beat.action]?.(beat, ctx),
    finish() {
      cut?.restore();
      if (daniel) {
        daniel.stopWalking();
        daniel.setVisible(false); // the hook puts him back behind the stool on a retry
      }
    },
  };
}
