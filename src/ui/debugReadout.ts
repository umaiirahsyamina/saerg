/**
 * debugReadout.ts — a tiny developer panel shown only with ?debug=1.
 *
 * It prints the player's position and the frame rate, which makes it easy to
 * read off coordinates when adjusting positions in assets.json.
 * (The full debug panel arrives in Milestone 2.)
 */
import type { World } from "../world/createWorld";

export function showDebugReadout(uiRoot: HTMLElement, world: World): void {
  const readout = document.createElement("pre");
  readout.className = "debug-readout";
  uiRoot.append(readout);

  const engine = world.scene.getEngine();
  // Updating the text 4 times a second is plenty and costs nothing.
  window.setInterval(() => {
    const p = world.player.camera.position;
    readout.textContent =
      `x ${p.x.toFixed(2)}  z ${p.z.toFixed(2)}\n` +
      `${engine.getFps().toFixed(0)} fps · ${world.scene.getActiveMeshes().length} meshes drawn`;
  }, 250);
}
