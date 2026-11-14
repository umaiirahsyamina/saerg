/**
 * main.ts — entry point. Runs once when the page loads and connects the parts:
 *
 *   world (3D)  ←→  game (rules)  ←→  UI (HUD, pause menu, debug panel)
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
import { DEBUG_FLAGS } from "./config";
import { Game } from "./core/Game";
import { Settings } from "./core/Settings";
import type { ScenarioInfo } from "./core/types";
import scenariosJson from "./data/scenarios.json";
import text from "./data/text.json";
import { createCrosshair } from "./ui/crosshair";
import { createDebugPanel } from "./ui/debugPanel";
import { fill } from "./ui/dom";
import { createHud } from "./ui/hud";
import { showLoadingScreen } from "./ui/loadingScreen";
import { createPauseMenu } from "./ui/pauseMenu";
import { createStateStub } from "./ui/stateStub";
import { showWebGLError } from "./ui/webglError";
import { createWorld } from "./world/createWorld";

/** How long the stand-in exit sequence lasts until Milestone 5 builds the real one. */
const EXIT_SEQUENCE_STUB_MS = 2500;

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
  const game = new Game(scenariosJson.scenarios as ScenarioInfo[]);
  const settings = new Settings(window.localStorage);

  const hud = createHud(uiRoot);
  const crosshair = createCrosshair(uiRoot);
  const pauseMenu = createPauseMenu(uiRoot, settings);
  const stateStub = createStateStub(uiRoot, game);

  /** Normally Esc (which frees the mouse) opens the pause menu. The debug panel can switch that off. */
  let autoPause = true;
  let pauseOpenedAt = 0;
  let wasPointerLocked = false;

  /** Makes the 3D world and the HUD match the game state. */
  function syncWorld(): void {
    const playing = game.isPlayable && !game.isPaused;
    world.player.enabled = playing;
    world.interactables.enabled = playing;
    hud.setVisible(game.isPlayable && game.state !== "INTRO");
    crosshair.setVisible(game.isPlayable);
    crosshair.setPointerLocked(world.player.isPointerLocked || pauseMenu.isOpen);
    if (!game.isPlayable && world.player.isPointerLocked) {
      document.exitPointerLock();
    }
    stateStub.refresh();
  }

  function openPause(): void {
    if (pauseMenu.isOpen || !game.isPlayable) {
      return;
    }
    game.setPaused(true);
    pauseMenu.open();
    pauseOpenedAt = performance.now();
    if (world.player.isPointerLocked) {
      document.exitPointerLock();
    }
    syncWorld();
  }

  function closePause(): void {
    pauseMenu.close();
    game.setPaused(false);
    syncWorld();
  }

  // ------------------------------------------------------------ pause menu
  pauseMenu.onResume = () => {
    closePause();
    world.player.lockPointer();
  };
  pauseMenu.onQuit = () => {
    pauseMenu.close();
    game.quit(); // records the result, then moves to THANKS
  };

  document.addEventListener("pointerlockchange", () => {
    const locked = world.player.isPointerLocked;
    // Pressing Esc makes the browser release the mouse; that is our "pause" signal.
    if (wasPointerLocked && !locked && autoPause) {
      openPause();
    }
    wasPointerLocked = locked;
    crosshair.setPointerLocked(locked || pauseMenu.isOpen);
  });

  // --------------------------------------------------------------- keyboard
  function useHint(): void {
    const hint = game.useHint();
    if (hint) {
      // Milestone 4 will also highlight the red flag inside the scenario overlay.
      hud.showNotice(fill(text.hud.hintUsed, { cost: hint.timePenalty }));
    }
  }
  hud.onHintClick = useHint;

  window.addEventListener("keydown", (event) => {
    if (event.repeat) {
      return;
    }
    if (event.code === "Escape" && pauseMenu.isOpen) {
      if (performance.now() - pauseOpenedAt > ESCAPE_GUARD_MS) {
        closePause();
      }
      return;
    }
    if (!game.isPlayable || game.isPaused) {
      return;
    }
    if (event.code === "KeyH") {
      useHint();
    } else if (event.code === "Tab") {
      event.preventDefault(); // stop the browser moving focus to the next button
      hud.toggleProgress();
    }
  });

  // ---------------------------------------------------- world → game → HUD
  world.interactables.onTargetChange = (target) => crosshair.setTarget(target);
  world.interactables.onInteract = (id) => {
    const kind = game.checkInteraction(id);
    if (kind === "later") {
      return; // the "wrongOrder" event below shows the message
    }
    // Scenarios take over here in Milestone 4. For now, just confirm the interaction.
    console.info(`[SAERG] Interacted with "${id}" (${kind})`);
    crosshair.flash(`Interacted: ${id}`);
  };

  game.events.on("wrongOrder", () => {
    hud.showNotice(text.hud.notNow);
    hud.flashObjective();
  });
  game.events.on("timerWarning", () => hud.showPa(text.pa.threeMinutes));
  game.events.on("stateChanged", ({ to }) => {
    syncWorld();
    if (to === "FAILED") {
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
  game.events.on("ended", (result) => console.info("[SAERG] Game ended:", result));

  settings.subscribe((values) => (world.player.sensitivityMultiplier = values.mouseSensitivity));

  // Once per frame: advance the countdown, then redraw the HUD.
  world.scene.onBeforeRenderObservable.add(() => {
    game.tick(engine.getDeltaTime() / 1000);
    hud.render(game.snapshot());
  });

  // TEMPORARY until Milestone 3 adds the consent, title and quiz screens:
  // skip straight from BOOT to the tutorial (free roam, timer not started).
  game.debugJumpToState("TUTORIAL");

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
    // ?debug=1&do=lockdown,safe,... runs debug commands on load (see debugPanel.ts).
    debugPanel.runScript(query.get("do") ?? "");
  }

  // Draw the scene every frame.
  engine.runRenderLoop(() => world.scene.render());
}

void start();
