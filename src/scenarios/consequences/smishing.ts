/**
 * consequences/smishing.ts — Scenario 2 (Day 2), the job scam empties the account (2D).
 *
 *   balanceDrains  the bank balance drops with each deposit while chat bubbles
 *                  ask for "one more deposit to withdraw"
 *   balanceZero    the last deposit: the balance hits RM0, the number stops replying
 *   totalLost      the total lost counts up in large red figures
 *
 * value of balanceDrains: the balances "1400|1300|1000" (start, then after each bubble);
 * detail: the chat bubbles, one per step.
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

/** The bank card on the left and the chat on the right; kept between beats. */
interface Layout {
  amount: HTMLElement;
  card: HTMLElement;
  chat: HTMLElement;
  balance: number;
}

function digits(text: string | undefined): number {
  return Number((text ?? "0").replace(/[^0-9.]/g, ""));
}

export function createSmishingScene(): ConsequenceScene {
  let layout: Layout | null = null;

  /** Builds the card and the chat once, and puts them back on the stage each beat. */
  function draw(ctx: SceneContext): Layout {
    if (!layout) {
      const card = el("div", "cq-bank");
      const amount = el("p", "cq-bank-amount cq-mono", "");
      card.append(amount);
      const chat = el("div", "cq-chat");
      layout = { amount, card, chat, balance: 0 };
    }
    const row = el("div", "cq-row");
    row.append(layout.card, layout.chat);
    ctx.stage.append(row);
    return layout;
  }

  /** Counts the balance from where it is to `to` over `ms`. */
  function countTo(ctx: SceneContext, view: Layout, to: number, ms: number): Promise<void> {
    const from = view.balance;
    return ctx
      .animate(ms, (t) => {
        view.amount.textContent = ringgit(mix(from, to, ease(t)));
      })
      .then(() => {
        view.balance = to;
      });
  }

  /** A chat bubble from the scammer: slides up, or fades in with reduced motion. */
  function bubble(
    ctx: SceneContext,
    view: Layout,
    text: string,
    className = "cq-bubble",
  ): Promise<void> {
    const item = el("p", className, text);
    view.chat.append(item);
    if (ctx.reducedMotion) {
      return fadeIn(ctx, item, 300);
    }
    return ctx.animate(300, (t) => {
      item.style.opacity = String(t);
      item.style.transform = `translateY(${Math.round((1 - t) * 12)}px)`;
    });
  }

  async function balanceDrains(beat: BeatDef, ctx: SceneContext): Promise<void> {
    const view = draw(ctx);
    const balances = parts(beat.value).map(Number);
    const bubbles = parts(beat.detail);
    view.balance = balances[0] ?? 0;
    view.amount.textContent = ringgit(view.balance);
    const step = beat.ms / Math.max(1, bubbles.length);
    for (let i = 0; i < bubbles.length; i += 1) {
      const next = balances[i + 1] ?? view.balance;
      await Promise.all([bubble(ctx, view, bubbles[i]), countTo(ctx, view, next, step * 0.6)]);
      await ctx.wait(step * 0.3);
    }
  }

  async function balanceZero(beat: BeatDef, ctx: SceneContext): Promise<void> {
    const view = draw(ctx);
    await countTo(ctx, view, digits(beat.value), beat.ms * 0.5);
    view.card.classList.add("is-empty");
    await bubble(ctx, view, beat.detail ?? "", "cq-chat-status");
  }

  function totalLost(beat: BeatDef, ctx: SceneContext): Promise<void> {
    const total = el("p", "cq-total cq-mono", ringgit(0));
    ctx.stage.append(total);
    const amount = digits(beat.value);
    return ctx.animate(beat.ms * 0.7, (t) => {
      total.textContent = ringgit(amount * ease(t));
    });
  }

  const actions: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
    balanceDrains,
    balanceZero,
    totalLost,
  };

  return {
    play: (beat, ctx) => actions[beat.action]?.(beat, ctx),
    finish() {
      layout = null;
    },
  };
}
