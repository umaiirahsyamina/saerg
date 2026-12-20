/**
 * consequences/vishing.ts — Scenario 3 (Day 2), where the RM18,400 went (2D).
 *
 *   moneyLeaves  the savings count down to RM0 as the money leaves the account
 *   muleSplit    it splits into three mule accounts, then joins again in a crypto wallet
 *   howFast      a clock dial fills up: the whole trip took "4 minutes"
 *
 * The boxes sit at fixed places on the stage (percentages), and the money "chips"
 * travel between them.
 */
import { el } from "../../ui/dom";
import type { BeatDef } from "./beats";
import {
  ease,
  fadeIn,
  mix,
  parts,
  ringgit,
  type ConsequenceScene,
  type SceneContext,
} from "./scene";

type Point = [number, number]; // [left %, top %] on the stage

const SAVINGS: Point = [13, 50];
const MULES: Point[] = [
  [50, 18],
  [50, 50],
  [50, 82],
];
const WALLET: Point = [87, 50];

/** The number in an amount such as "RM6,200". */
function digits(text: string): number {
  return Number(text.replace(/[^0-9.]/g, ""));
}

/** A labelled box centred on a point of the stage. */
function box(
  stage: HTMLElement,
  [left, top]: Point,
  label: string,
  className = "cq-node",
): HTMLElement {
  const node = el("div", className);
  node.style.left = `${left}%`;
  node.style.top = `${top}%`;
  node.append(el("span", "cq-label", label));
  stage.append(node);
  return node;
}

/** Moves a chip from one point to another as t goes from 0 to 1. */
function place(chip: HTMLElement, from: Point, to: Point, t: number): void {
  chip.style.left = `${mix(from[0], to[0], t)}%`;
  chip.style.top = `${mix(from[1], to[1], t)}%`;
}

function moneyLeaves(beat: BeatDef, ctx: SceneContext): Promise<void> {
  ctx.stage.classList.add("cq-map");
  const total = Number(beat.value ?? 0);
  const savings = box(ctx.stage, SAVINGS, beat.detail ?? "");
  const amount = el("span", "cq-mono cq-amount", ringgit(total));
  savings.append(amount);
  const chip = el("span", "cq-chip cq-mono", ringgit(total));
  ctx.stage.append(chip);

  return ctx.animate(beat.ms * 0.85, (t) => {
    amount.textContent = ringgit(total * (1 - ease(t)));
    // The money moves off to the middle of the stage (where the mules will appear).
    place(chip, SAVINGS, [42, 50], ctx.reducedMotion ? 1 : ease(t));
    chip.style.opacity = ctx.reducedMotion ? String(t) : "1";
  });
}

async function muleSplit(beat: BeatDef, ctx: SceneContext): Promise<void> {
  ctx.stage.classList.add("cq-map");
  const amounts = parts(beat.value);
  const labels = parts(beat.detail);
  const mules = MULES.map((point, i) => box(ctx.stage, point, labels[i] ?? ""));
  const wallet = box(ctx.stage, WALLET, labels[3] ?? "", "cq-node is-danger");
  // Each box shows the amount it holds at the moment, under its label.
  const held = [...mules, wallet].map((node) => {
    const amount = el("span", "cq-mono cq-amount", "");
    node.append(amount);
    return amount;
  });
  const walletTotal = ringgit(amounts.reduce((sum, amount) => sum + digits(amount), 0));

  if (ctx.reducedMotion) {
    // Calm version: no moving money; the boxes fade in, in order, with their amounts.
    [...mules, wallet].forEach((node) => (node.style.opacity = "0"));
    for (let i = 0; i < mules.length; i += 1) {
      held[i].textContent = amounts[i] ?? "";
      await fadeIn(ctx, mules[i], beat.ms * 0.15);
    }
    held[3].textContent = walletTotal;
    await fadeIn(ctx, wallet, beat.ms * 0.2);
    return;
  }

  const chips = MULES.map((_, i) => {
    const chip = el("span", "cq-chip cq-mono", amounts[i] ?? "");
    ctx.stage.append(chip);
    return chip;
  });
  const setChipsVisible = (visible: boolean): void =>
    chips.forEach((chip) => (chip.style.visibility = visible ? "visible" : "hidden"));

  // First: the money splits three ways and lands in the mule accounts.
  await ctx.animate(beat.ms * 0.35, (t) => {
    chips.forEach((chip, i) => place(chip, SAVINGS, MULES[i], ease(t)));
  });
  setChipsVisible(false);
  chips.forEach((_, i) => (held[i].textContent = amounts[i] ?? ""));
  await ctx.wait(beat.ms * 0.15);

  // Then: it all leaves the mules and joins up in the wallet.
  chips.forEach((_, i) => (held[i].textContent = ""));
  setChipsVisible(true);
  await ctx.animate(beat.ms * 0.35, (t) => {
    chips.forEach((chip, i) => place(chip, MULES[i], WALLET, ease(t)));
  });
  setChipsVisible(false);
  held[3].textContent = walletTotal;
}

function howFast(beat: BeatDef, ctx: SceneContext): Promise<void> {
  const dial = el("div", "cq-dial");
  const label = el("p", "cq-dial-label cq-mono", beat.value ?? "");
  dial.append(label);
  ctx.stage.append(dial);
  if (ctx.reducedMotion) {
    dial.style.setProperty("--filled", "100%");
    return fadeIn(ctx, dial, 600);
  }
  // The ring fills like a clock hand going round once.
  return ctx.animate(beat.ms * 0.8, (t) => {
    dial.style.setProperty("--filled", `${Math.round(ease(t) * 100)}%`);
  });
}

const ACTIONS: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
  moneyLeaves,
  muleSplit,
  howFast,
};

export function createVishingScene(): ConsequenceScene {
  return {
    play: (beat, ctx) => ACTIONS[beat.action]?.(beat, ctx),
    finish() {
      // Nothing in the 3D world was changed.
    },
  };
}
