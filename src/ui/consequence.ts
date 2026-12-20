/**
 * consequence.ts — the animated consequence after an unsafe choice (Milestone 10;
 * CLAUDE.md Section 6: "Unsafe → consequence sequence → Breach Meter +1 → −60 s → debrief").
 *
 * The player runs the beats from scenarios.json in order:
 *
 *   1. show the beat's caption (read out to screen readers),
 *   2. let the scenario's scene draw it (src/scenarios/consequences/),
 *   3. wait for the beat's length in GAME time, so the pause menu freezes everything.
 *
 * Then the closing message and Continue appear; Continue leads to the debrief.
 * A Skip button appears after 2 s, or at once if the player has already seen
 * this consequence (a breach on a retry). Skip jumps straight to the message.
 *
 * The panel has two looks:
 *   - normal: a dark-red backdrop with the 2D drawing in the panel,
 *   - world view: the backdrop turns clear and the panel shrinks to a caption bar
 *     at the bottom, so a 3D camera cut can be watched.
 */
import text from "../data/text.json";
import { skipDelayMs } from "../scenarios/consequences/beats";
import type { SceneContext, SceneFactory } from "../scenarios/consequences/scene";
import type { Closer, ConsequenceRequest, WaitFn } from "../scenarios/types";
import { el } from "./dom";

export interface ConsequencePlayerOptions {
  /** Element the panel is added to. */
  parent: HTMLElement;
  /** One scene per scenario id. A scenario without a scene shows the captions only. */
  scenes: Record<string, SceneFactory>;
  /** Game-time wait and animation (GameClock), so pausing freezes the animation. */
  wait: WaitFn;
  animate: (milliseconds: number, onFrame: (progress: number) => void) => Promise<void>;
  /** True when the player's system asks for less motion. Defaults to the CSS media query. */
  reducedMotion?: () => boolean;
}

export type ShowConsequence = (request: ConsequenceRequest, onDone: () => void) => Closer;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function createConsequencePlayer(options: ConsequencePlayerOptions): ShowConsequence {
  /** Consequences already shown this session ("scenarioId/consequenceId"). */
  const seen = new Set<string>();

  return function showConsequence(request, onDone) {
    const { consequence } = request;
    const key = `${request.scenarioId}/${request.consequenceId}`;
    const alreadySeen = seen.has(key);
    seen.add(key);

    // ---------- Build the panel ----------
    const backdrop = el("div", "overlay-backdrop consequence-backdrop");
    const screen = el("div", "consequence-screen");
    screen.setAttribute("aria-hidden", "true");
    const panel = el("section", "panel consequence");
    panel.setAttribute("role", "alertdialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "consequence-title");

    const heading = el("h2", "", consequence.title);
    heading.id = "consequence-title";
    heading.tabIndex = -1;
    // The drawing is decoration; the captions carry the meaning for screen readers.
    const stage = el("div", "consequence-stage");
    stage.setAttribute("aria-hidden", "true");
    const caption = el("p", "consequence-caption");
    caption.setAttribute("aria-live", "polite");
    const message = el("p", "consequence-message", consequence.message);
    message.hidden = true;

    const actions = el("div", "consequence-actions");
    // Not a "menu-button": the test scripts click `.consequence .menu-button` for Continue.
    const skip = el("button", "consequence-skip", text.consequence.skip);
    skip.type = "button";
    skip.setAttribute("aria-label", text.consequence.skipLabel);
    skip.hidden = true;
    const button = el("button", "menu-button", text.common.continue);
    button.type = "button";
    button.hidden = true;
    actions.append(skip, button);

    panel.append(heading, stage, caption, message, actions);
    backdrop.append(screen, panel);
    options.parent.append(backdrop);
    heading.focus();

    // ---------- Playing ----------
    /** playing → ended (message showing) → closed (panel removed). */
    let state: "playing" | "ended" | "closed" = "playing";
    const scene = options.scenes[request.scenarioId]?.();
    let sceneFinished = false;

    /** Puts the 3D world back. Runs once, whether the scene ended, was skipped or closed. */
    function finishScene(): void {
      if (sceneFinished) {
        return;
      }
      sceneFinished = true;
      try {
        scene?.finish();
      } catch (error) {
        console.warn("[consequence] Could not restore the scene", error);
      }
    }

    function setWorldView(on: boolean): void {
      backdrop.classList.toggle("is-world", on);
    }

    const context: SceneContext = {
      stage,
      screen,
      wait: options.wait,
      // Frames that arrive after Skip are ignored, so nothing redraws over the message.
      animate: (ms, onFrame) =>
        options.animate(ms, (progress) => {
          if (state === "playing") {
            onFrame(progress);
          }
        }),
      reducedMotion: (options.reducedMotion ?? prefersReducedMotion)(),
      setWorldView: (on) => {
        if (state === "playing") {
          setWorldView(on);
        }
      },
    };

    /** The end of the animation (or Skip): show the message and Continue. */
    function end(): void {
      if (state !== "playing") {
        return;
      }
      state = "ended";
      finishScene();
      setWorldView(false);
      screen.replaceChildren();
      stage.style.transform = "";
      // A scene whose last beat was in 3D leaves the stage empty: hide the empty box.
      stage.hidden = stage.childElementCount === 0;
      skip.hidden = true;
      message.hidden = false;
      button.hidden = false;
      button.focus();
    }

    async function play(): Promise<void> {
      for (const beat of consequence.beats) {
        if (state !== "playing") {
          return;
        }
        // Each beat starts on a clean stage and screen.
        stage.replaceChildren();
        stage.className = "consequence-stage";
        stage.style.transform = "";
        screen.replaceChildren();
        caption.textContent = beat.caption;
        let drawing: Promise<void> | void = undefined;
        try {
          drawing = scene?.play(beat, context);
        } catch (error) {
          console.warn(`[consequence] Beat "${beat.action}" failed`, error);
        }
        // The beat lasts at least its length, and longer only if the drawing needs it.
        await Promise.all([
          Promise.resolve(drawing).catch((error: unknown) =>
            console.warn(`[consequence] Beat "${beat.action}" failed`, error),
          ),
          options.wait(beat.ms),
        ]);
      }
      end();
    }

    skip.addEventListener("click", end);
    button.addEventListener("click", () => {
      close();
      onDone();
    });

    const delay = skipDelayMs(alreadySeen);
    if (delay === 0) {
      skip.hidden = false;
    } else {
      void options.wait(delay).then(() => {
        if (state === "playing") {
          skip.hidden = false;
        }
      });
    }
    void play();

    function close(): void {
      state = "closed";
      finishScene();
      backdrop.remove();
    }
    return close;
  };
}
