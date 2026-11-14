/**
 * main.ts — entry point. Runs once when the page loads.
 *
 * 1. Find the canvas and the UI layer in index.html.
 * 2. Start the Babylon.js engine (or show a friendly message if WebGL is missing).
 * 3. Show the loading screen and build the 3D world.
 * 4. Connect the world to the small walking-around UI (crosshair and prompts).
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import "./styles/main.css";
import { DEBUG_FLAGS } from "./config";
import { createCrosshair } from "./ui/crosshair";
import { showDebugReadout } from "./ui/debugReadout";
import { showLoadingScreen } from "./ui/loadingScreen";
import { showWebGLError } from "./ui/webglError";
import { createWorld } from "./world/createWorld";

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

  // BOOT: download the models while the bar fills up.
  const loading = showLoadingScreen(uiRoot);
  const world = await createWorld(engine, canvas, (fraction) => loading.setProgress(fraction));
  await world.scene.whenReadyAsync();
  loading.hide();

  // Walking-around UI.
  const crosshair = createCrosshair(uiRoot);
  world.interactables.onTargetChange = (target) => crosshair.setTarget(target);
  world.interactables.onInteract = (id) => {
    // Milestone 1 only confirms the interaction. Scenarios take over in Milestone 4.
    console.info(`[SAERG] Interacted with "${id}"`);
    crosshair.flash(`Interacted: ${id}`);
  };
  crosshair.setPointerLocked(world.player.isPointerLocked);
  document.addEventListener("pointerlockchange", () =>
    crosshair.setPointerLocked(world.player.isPointerLocked),
  );

  if (DEBUG_FLAGS.debug) {
    showDebugReadout(uiRoot, world);
    // Developer shortcut: ?debug=1&cam=x,z,lookX,lookY,lookZ starts the player elsewhere.
    const cam = new URLSearchParams(window.location.search).get("cam")?.split(",").map(Number);
    if (cam && cam.length === 5 && cam.every((value) => Number.isFinite(value))) {
      world.player.teleport(new Vector3(cam[0], 0, cam[1]), new Vector3(cam[2], cam[3], cam[4]));
      crosshair.setPointerLocked(true); // hide the hint so the view is clear
    }
    // Developer shortcut: ?debug=1&overview=1 shows the room from above (through the ceiling).
    if (new URLSearchParams(window.location.search).has("overview")) {
      const overview = new FreeCamera("overviewCamera", new Vector3(0, 11, -0.01), world.scene);
      overview.setTarget(Vector3.Zero());
      world.scene.activeCamera = overview;
      world.scene.meshes
        .filter((mesh) => mesh.name.startsWith("Plane.041"))
        .forEach((mesh) => mesh.setEnabled(false));
      world.interactables.enabled = false;
      crosshair.setPointerLocked(true);
    }
  }

  // Draw the scene every frame.
  engine.runRenderLoop(() => world.scene.render());
}

void start();
