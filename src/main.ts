/**
 * main.ts — entry point. Runs once when the page loads and connects the parts:
 *
 *   world (3D)  ←→  game (rules)  ←→  UI (screens, HUD, panels, pause menu)
 *
 * 1. Start the Babylon.js engine (or show a friendly message if WebGL is missing).
 * 2. Show the loading screen and build the 3D world.
 * 3. Create the game logic and the UI.
 * 4. Wire them together: input → game, game events → UI, game state → world.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import "./styles/main.css";
import "./styles/hud.css";
import "./styles/menus.css";
import "./styles/screens.css";
import "./styles/scenarios.css";
import { DEBUG_FLAGS } from "./config";
import { Game } from "./core/Game";
import { Session } from "./core/Session";
import { Settings } from "./core/Settings";
import scenariosJson from "./data/scenarios.json";
import text from "./data/text.json";
import { createSubtitleVoicePlayer } from "./audio/VoicePlayer";
import { GameClock } from "./scenarios/GameClock";
import { createRunnerUi } from "./scenarios/runnerUi";
import { ScenarioRunner } from "./scenarios/ScenarioRunner";
import { createStubFlow } from "./scenarios/stubFlow";
import type { ScenarioDef } from "./scenarios/types";
import { createCrosshair } from "./ui/crosshair";
import { createDebugPanel } from "./ui/debugPanel";
import { el, fill } from "./ui/dom";
import { createHud } from "./ui/hud";
import { showLoadingScreen } from "./ui/loadingScreen";
import { createPauseMenu } from "./ui/pauseMenu";
import { createScreenManager } from "./ui/screens";
import { createSubtitleBar } from "./ui/subtitleBar";
import { showWebGLError } from "./ui/webglError";
import { createWorld } from "./world/createWorld";

/** How long the stand-in exit sequence lasts until Milestone 5 builds the real one. */
const EXIT_SEQUENCE_STUB_MS = 2500;

/** How long the next scenario's object pulses after it becomes the objective. */
const TARGET_GLOW_MS = 15000;

/** ?debug=1&fast=1 runs scenario timing (speech, typing, waits) this many times faster. */
const FAST_DEBUG_SCALE = 0.05;

/** Time between red flags appearing in a debrief. */
const DEBRIEF_REVEAL_MS = 1200;

/** Ignore Esc for a moment after the menu opens, so one key press cannot open and close it. */
const ESCAPE_GUARD_MS = 300;

/** Looks up an element by id and stops with a clear error if index.html is missing it. */
function getRequiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`index.html is missing the #${id} element`);
  }
  return element as T;
}

async function start(): Promise<void> {
  const canvas = getRequiredElement<HTMLCanvasElement>("game-canvas");
  const uiRoot = getRequiredElement<HTMLDivElement>("ui-root");

  let engine: Engine;
  try {
    // "true" switches on antialiasing (smoother edges).
    engine = new Engine(canvas, true);
  } catch (error) {
    // The browser could not create a WebGL context (very old browser or disabled GPU).
    console.error("[SAERG] WebGL is unavailable:", error);
    showWebGLError(uiRoot);
    return;
  }
  window.addEventListener("resize", () => engine.resize());

  // ------------------------------------------------------------------ BOOT
  const loading = showLoadingScreen(uiRoot);
  const world = await createWorld(engine, canvas, (fraction) => loading.setProgress(fraction));
  await world.scene.whenReadyAsync();
  loading.hide();

  // ------------------------------------------------------- game logic + UI
  const scenarioDefs = scenariosJson.scenarios as unknown as ScenarioDef[];
  const game = new Game(scenarioDefs);
  /** Scenario timing runs on this clock, which stops while the game is paused. */
  const clock = new GameClock();
  const session = new Session();
  const settings = new Settings(window.localStorage);

  // The order here is the stacking order on screen: later ones sit on top.
  const hud = createHud(uiRoot);
  const crosshair = createCrosshair(uiRoot);
  const overlayRoot = el("div", "overlay-root"); // choice panel, debrief, consequence
  uiRoot.append(overlayRoot);
  const subtitles = createSubtitleBar(uiRoot, settings);
  const screens = createScreenManager(uiRoot, { game, session });
  const pauseMenu = createPauseMenu(uiRoot, settings);

  /** Normally Esc (which frees the mouse) opens the pause menu. The debug panel can switch that off. */
  let autoPause = true;
  let pauseOpenedAt = 0;
  let wasPointerLocked = false;
  /** True while a scenario panel (choices, debrief, ...) is open over the 3D view. */
  let overlayOpen = false;
  /** Set just before WE release the mouse, so that release is not mistaken for Esc. */
  let expectingUnlock = false;

  /** Frees the mouse on purpose (a panel or screen needs it), without opening the pause menu. */
  function releasePointer(): void {
    if (world.player.isPointerLocked) {
      expectingUnlock = true;
      document.exitPointerLock();
    }
  }

  /** Makes the 3D world and the HUD match the game state. */
  function syncWorld(): void {
    const inOffice = game.isPlayable && !screens.isOpen;
    const walking = inOffice && !game.isPaused && !overlayOpen;
    world.player.enabled = walking;
    world.interactables.enabled = walking;
    hud.setVisible(inOffice);
    hud.setCompact(overlayOpen);
    crosshair.setVisible(inOffice && !overlayOpen);
    crosshair.setPointerLocked(world.player.isPointerLocked || pauseMenu.isOpen);
    if (!walking) {
      releasePointer();
    }
  }

  /** Called by scenario panels when they open and close. */
  function setOverlayOpen(open: boolean): void {
    overlayOpen = open;
    syncWorld();
    if (!open && game.isPlayable && !screens.isOpen && !pauseMenu.isOpen) {
      // Closing a panel is a click or key press, so the browser lets us take the mouse back.
      world.player.lockPointer();
    }
  }

  // Scenarios 1–3 are played from scenarios.json by the generic runner.
  const runner = new ScenarioRunner({
    game,
    scenarios: scenarioDefs,
    ui: createRunnerUi({
      overlayRoot,
      setOverlayOpen,
      showNotice: (message, seconds) => hud.showNotice(message, seconds),
      debriefRevealMs: () => Math.max(40, DEBRIEF_REVEAL_MS * clock.scale),
    }),
    voice: createSubtitleVoicePlayer(subtitles, clock.wait),
    wait: clock.wait,
  });

  // TEMPORARY: scenarios 4–6 still use a plain three-way choice until Milestone 5.
  const stubFlow = createStubFlow({
    game,
    overlayRoot,
    setOverlayOpen,
    showNotice: (message) => hud.showNotice(message),
  });

  /** The player pressed E on the current scenario's object. */
  function startCurrentScenario(): void {
    world.interactables.setGlow(null);
    if (runner.canRunCurrent()) {
      runner.start();
    } else {
      stubFlow.start();
    }
  }

  /** Closes any scenario overlay or panel. */
  function resetScenarios(): void {
    runner.reset();
    stubFlow.reset();
  }

  // ------------------------------------------------------------ pause menu
  function openPause(): void {
    if (pauseMenu.isOpen || !game.isPlayable || screens.isOpen) {
      return;
    }
    game.setPaused(true);
    pauseMenu.open();
    pauseOpenedAt = performance.now();
    syncWorld();
  }

  function closePause(): void {
    pauseMenu.close();
    game.setPaused(false);
    syncWorld();
  }

  pauseMenu.onResume = () => {
    closePause();
    if (!overlayOpen) {
      world.player.lockPointer();
    }
  };
  pauseMenu.onQuit = () => {
    pauseMenu.close();
    game.quit(); // records the result, then moves to THANKS
  };

  document.addEventListener("pointerlockchange", () => {
    const locked = world.player.isPointerLocked;
    if (wasPointerLocked && !locked) {
      if (expectingUnlock) {
        expectingUnlock = false; // we released the mouse ourselves
      } else if (autoPause) {
        // Pressing Esc makes the browser release the mouse; that is our "pause" signal.
        openPause();
      }
    }
    wasPointerLocked = locked;
    crosshair.setPointerLocked(locked || pauseMenu.isOpen);
  });

  // --------------------------------------------------------------- keyboard
  function useHint(): void {
    const hint = game.useHint();
    if (hint) {
      hud.showNotice(fill(text.hud.hintUsed, { cost: hint.timePenalty }));
      runner.showHint(hint.flagId); // points at the red flag inside the overlay
    }
  }
  hud.onHintClick = useHint;

  window.addEventListener("keydown", (event) => {
    if (event.repeat) {
      return;
    }
    if (event.code === "Escape") {
      if (pauseMenu.isOpen) {
        if (performance.now() - pauseOpenedAt > ESCAPE_GUARD_MS) {
          closePause();
        }
      } else if (overlayOpen) {
        // With a panel open the mouse is already free, so Esc reaches us as a normal key.
        openPause();
      }
      return;
    }
    if (!game.isPlayable || game.isPaused || screens.isOpen) {
      return;
    }
    if (event.code === "KeyH") {
      useHint();
    } else if (event.code === "KeyI") {
      runner.toggleInspect();
    } else if (event.code === "Tab") {
      event.preventDefault(); // stop the browser moving focus to the next button
      hud.toggleProgress();
    } else if (event.code === "Enter" && game.state === "TUTORIAL" && !overlayOpen) {
      // TEMPORARY: the real tutorial (Milestone 5) starts the lockdown when it ends.
      game.startLockdown();
    }
  });

  // ---------------------------------------------------- world → game → UI
  world.interactables.onTargetChange = (target) => crosshair.setTarget(target);
  world.interactables.onInteract = (id) => {
    // "later" objects show "Not now..." through the wrongOrder event below.
    if (game.checkInteraction(id) === "current") {
      startCurrentScenario();
    }
  };

  game.events.on("wrongOrder", () => {
    hud.showNotice(text.hud.notNow);
    hud.flashObjective();
  });
  game.events.on("timerWarning", () => hud.showPa(text.pa.threeMinutes));
  game.events.on("stateChanged", ({ to }) => {
    if (to !== "LOCKDOWN") {
      resetScenarios(); // e.g. the timer ran out while a panel was open
      world.interactables.setGlow(null);
    }
    if (pauseMenu.isOpen && !game.isPlayable) {
      pauseMenu.close();
    }
    screens.show(to);
    syncWorld();

    if (to === "LOCKDOWN") {
      hud.showPa(text.pa.lockdown);
      const notice = scenarioDefs[game.scenarioIndex]?.activation?.notice;
      if (notice) {
        hud.showNotice(notice, 6); // "New email from IT Helpdesk"
      }
    } else if (to === "FAILED") {
      // Milestone 5 plays a failure sequence here. Until then, go straight to the ending.
      window.setTimeout(() => game.finishFailure(), 0);
    } else if (to === "EXIT_SEQUENCE") {
      // Stand-in for the exit sequence built in Milestone 5.
      hud.showPa(text.pa.lifted);
      window.setTimeout(() => {
        if (game.state === "EXIT_SEQUENCE") {
          game.finishExitSequence();
        }
      }, EXIT_SEQUENCE_STUB_MS);
    }
  });
  // When a scenario becomes the objective, its object pulses for a while to draw the eye
  // (the laptop "pings", the phone buzzes or rings, the USB drive catches the light).
  let glowTimer = 0;
  game.events.on("phaseChanged", ({ phase }) => {
    window.clearTimeout(glowTimer);
    if (game.state === "LOCKDOWN" && phase === "EXPLORE") {
      world.interactables.setGlow(game.currentScenario.locationObjectId);
      glowTimer = window.setTimeout(() => world.interactables.setGlow(null), TARGET_GLOW_MS);
    } else {
      world.interactables.setGlow(null);
    }
  });
  game.events.on("ended", (result) => console.info("[SAERG] Game ended:", result));

  settings.subscribe((values) => (world.player.sensitivityMultiplier = values.mouseSensitivity));

  // Once per frame: advance the countdown, then redraw the HUD.
  world.scene.onBeforeRenderObservable.add(() => {
    const elapsedMs = engine.getDeltaTime();
    game.tick(elapsedMs / 1000);
    if (!game.isPaused) {
      clock.update(elapsedMs);
    }
    hud.render(game.snapshot());
  });

  // Loading is finished: BOOT → CONSENT.
  game.goTo("CONSENT");

  // ------------------------------------------------------------------ debug
  if (DEBUG_FLAGS.debug) {
    const query = new URLSearchParams(window.location.search);
    const debugPanel = createDebugPanel(uiRoot, game, {
      getWorldInfo: () => {
        const position = world.player.camera.position;
        return (
          `x ${position.x.toFixed(2)}  z ${position.z.toFixed(2)}\n` +
          `${engine.getFps().toFixed(0)} fps · ${world.scene.getActiveMeshes().length} meshes drawn`
        );
      },
      beforeAction: resetScenarios,
      startScenario: startCurrentScenario,
      useHint,
      chooseOption: (optionId) => runner.chooseOption(optionId),
      openPause,
      toggleProgress: () => hud.toggleProgress(),
      setAutoPause: (enabled) => (autoPause = enabled),
    });

    // ?debug=1&cam=x,z,lookX,lookY,lookZ starts the player somewhere else.
    const cam = query.get("cam")?.split(",").map(Number);
    if (cam && cam.length === 5 && cam.every((value) => Number.isFinite(value))) {
      world.player.teleport(new Vector3(cam[0], 0, cam[1]), new Vector3(cam[2], cam[3], cam[4]));
    }
    // ?debug=1&overview=1 shows the room from above (through the ceiling).
    if (query.has("overview")) {
      const overview = new FreeCamera("overviewCamera", new Vector3(0, 11, -0.01), world.scene);
      overview.setTarget(Vector3.Zero());
      world.scene.activeCamera = overview;
      world.scene.meshes
        .filter((mesh) => mesh.name.startsWith("Plane.041"))
        .forEach((mesh) => mesh.setEnabled(false));
    }
    // ?debug=1&fast=1 speeds up speech, typing and waits inside scenarios.
    if (query.has("fast")) {
      clock.scale = FAST_DEBUG_SCALE;
      // Also push the clock from a timer, so a slow frame rate cannot hold a test script up.
      window.setInterval(() => clock.update(20), 20);
    }
    // ?debug=1&do=lockdown,safe,... runs debug commands on load (see debugPanel.ts).
    void debugPanel.runScript(query.get("do") ?? "");
  }

  // Draw the scene every frame.
  engine.runRenderLoop(() => world.scene.render());
}

void start();
