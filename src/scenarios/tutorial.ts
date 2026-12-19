/**
 * tutorial.ts — the untimed TUTORIAL (CLAUDE.md Section 8.1, step 6):
 *
 *   1. walk to the desk (WASD),
 *   2. look at the computer and press E,
 *   3. open the harmless HR "Welcome to Nexora!" email and practise inspect
 *      mode: pointing at the sender reveals the real domain nexora.com.my,
 *   4. tooltips explain the HUD and hints,
 *   5. the lockdown starts.
 *
 * A banner at the top of the screen always says what to do next. The tutorial
 * can be skipped at any time (Enter, or the Skip button).
 *
 * The email is shown with the same EmailOverlay as Scenario 1, so the player
 * practises on exactly the screen they are about to be tested on.
 */
import type { Game } from "../core/Game";
import text from "../data/text.json";
import { el } from "../ui/dom";
import { showTooltips } from "../ui/tooltips";
import type { World } from "../world/createWorld";
import { boundsOf } from "../world/OfficeBuilder";
import { EmailOverlay } from "./overlays/EmailOverlay";
import type { ScenarioDef } from "./types";

export interface TutorialOptions {
  game: Game;
  world: World;
  /** The phishing scenario, whose inbox contains the HR email used here. */
  phishing: ScenarioDef;
  uiRoot: HTMLElement;
  overlayRoot: HTMLElement;
  /** Tell the rest of the UI that a panel is open (frees the mouse, stops walking). */
  setOverlayOpen: (open: boolean) => void;
  /** Tell the HUD that the guided tour is running, so every part of it stays visible. */
  setHudTour: (running: boolean) => void;
}

export interface Tutorial {
  /** Begin at step 1. */
  start(): void;
  /** Stop and tidy up without starting the lockdown (the game moved on). */
  stop(): void;
  /** Skip the rest and start the lockdown. */
  skip(): void;
  /** The player pressed E on an object. Returns true if the tutorial used it. */
  handleInteract(objectId: string): boolean;
  /** The I key was pressed. */
  toggleInspect(): void;
  readonly isActive: boolean;
}

type Step = "idle" | "walk" | "sit" | "email" | "tooltips";

/** How close to the computer counts as "at the desk", in metres. */
const DESK_DISTANCE = 2.3;
const DESK_OBJECT = "laptop";
const TUTORIAL_FLAG = "tutorial-sender";

export function createTutorial(options: TutorialOptions): Tutorial {
  const { game, world } = options;
  const copy = text.tutorial;

  // ------------------------------------------------------------------ banner
  const banner = el("section", "panel tutorial-banner");
  banner.setAttribute("role", "status");
  banner.hidden = true;
  const instruction = el("p", "tutorial-text");
  const action = el("button", "menu-button", copy.finishInspect);
  action.type = "button";
  action.hidden = true;
  const skipButton = el("button", "tutorial-skip", `${copy.skip} (Enter)`);
  skipButton.type = "button";
  banner.append(el("span", "hud-label", copy.title), instruction, action, skipButton);
  options.uiRoot.append(banner);

  let step: Step = "idle";
  let overlay: EmailOverlay | null = null;
  let inspecting = false;
  let closeTooltips: (() => void) | null = null;
  let distanceCheck = 0;

  function setStep(next: Step, message: string): void {
    step = next;
    instruction.textContent = message;
    action.hidden = true;
    banner.hidden = next === "idle";
  }

  /** Where the computer is, for the "walk to your desk" check. */
  function deskPosition(): { x: number; z: number } | null {
    const desk = world.objects.get(DESK_OBJECT);
    if (!desk) return null;
    const { min, max } = boundsOf(desk.meshes);
    return { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
  }

  /** Removes everything the tutorial put on screen. */
  function tidy(): void {
    window.clearInterval(distanceCheck);
    closeTooltips?.();
    closeTooltips = null;
    options.setHudTour(false);
    if (overlay) {
      overlay.dispose();
      overlay = null;
      options.setOverlayOpen(false);
    }
    world.interactables.setGlowing([]);
    setStep("idle", "");
  }

  // ------------------------------------------------------------------- steps
  function startWalk(): void {
    setStep("walk", copy.walk);
    world.interactables.setGlowing([DESK_OBJECT]);
    const desk = deskPosition();
    distanceCheck = window.setInterval(() => {
      const player = world.player.camera.position;
      if (!desk || Math.hypot(player.x - desk.x, player.z - desk.z) < DESK_DISTANCE) {
        window.clearInterval(distanceCheck);
        if (step === "walk") {
          setStep("sit", copy.sit);
        }
      }
    }, 250);
  }

  function openEmail(): void {
    window.clearInterval(distanceCheck);
    world.interactables.setGlowing([]);
    setStep("email", `${copy.openEmail} ${copy.inspect}`);

    // Scenario 1's mail client, but with only the genuine HR email in the inbox
    // and one thing to find: the sender's real domain.
    const content = options.phishing.content as { emails: { id: string }[] };
    const hrEmail = content.emails.find((email) => email.id === "hr");
    const practice: ScenarioDef = {
      ...options.phishing,
      id: "tutorial",
      nodes: undefined,
      redFlags: [{ id: TUTORIAL_FLAG, text: copy.senderFlag, anchor: "email-from-address" }],
      content: {
        ...content,
        emails: hrEmail ? [{ ...hrEmail, scenarioEmail: true, unread: true }] : [],
      },
    };
    overlay = new EmailOverlay(options.overlayRoot, practice, copy.flagsTitle);
    overlay.onInspectToggle = toggleInspect;
    overlay.onFlagInspected = (flagId) => {
      if (inspecting && flagId === TUTORIAL_FLAG && step === "email") {
        overlay?.markFlag(flagId, "found");
        instruction.textContent = copy.inspected;
        action.hidden = false;
        action.focus();
      }
    };
    overlay.setCanLeave(false);
    void overlay.presentNode({ view: "email", options: [] });
    overlay.show();
    inspecting = false;
    options.setOverlayOpen(true);
  }

  function startTooltips(): void {
    overlay?.dispose();
    overlay = null;
    setStep("tooltips", "");
    banner.hidden = true;
    // The panel stays "open" so the mouse remains free for the Next button.
    options.setHudTour(true);
    options.setOverlayOpen(true);
    closeTooltips = showTooltips(
      options.uiRoot,
      copy.tooltips,
      { next: copy.tooltipNext, last: copy.tooltipStart },
      () => {
        closeTooltips = null;
        finish();
      },
    );
  }

  /** Ends the tutorial and starts the Day 1 countdown (10:00). */
  function finish(): void {
    const wasOpen = step !== "walk" && step !== "sit";
    tidy();
    if (wasOpen) {
      options.setOverlayOpen(false);
    }
    if (game.state === "TUTORIAL") {
      game.startLockdown();
    }
  }

  function toggleInspect(): void {
    if (overlay && step === "email") {
      inspecting = !inspecting;
      overlay.setInspectMode(inspecting);
    }
  }

  action.addEventListener("click", startTooltips);
  skipButton.addEventListener("click", finish);

  return {
    get isActive(): boolean {
      return step !== "idle";
    },
    start: startWalk,
    stop: tidy,
    skip: finish,
    toggleInspect,
    handleInteract(objectId: string): boolean {
      // Pressing E on the computer works from step 1 too, for players who walk straight there.
      if ((step === "walk" || step === "sit") && objectId === DESK_OBJECT) {
        openEmail();
        return true;
      }
      return false;
    },
  };
}
