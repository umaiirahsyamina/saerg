/**
 * hooks/shoulderSurfing.ts — Scenario 6: Daniel behind the player's chair
 * (CLAUDE.md Section 8.7).
 *
 *   - Daniel walks up and stands close behind the player's workstation,
 *   - a short CAMERA CUT shows the screen from his eye line: what he can see,
 *   - "Step back": he moves away; "Type anyway": he has what he came for and leaves.
 *
 * The office model has no window, so the "reflection in the window" from the
 * specification is not shown; the cut shows his line of sight only.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import type { World } from "../../world/createWorld";
import type { ScenarioHook } from "./index";

/** Floor points [x, z] in room coordinates (see assets.json). */
const START: [number, number] = [0, -3.3]; // by the exit door, at the end of the corridor
/** Up the corridor between the desk pods to just behind the player's chair. */
const TO_THE_CHAIR: [number, number][] = [
  [0, -1.5],
  [-0.25, 0.5],
];
const STEPPED_BACK: [number, number] = [0.15, 1.7];
const AWAY: [number, number][] = [
  [0, -1.5],
  [0.4, -3.3],
];
/** The player's monitor, which Daniel looks at. */
const MONITOR = new Vector3(-1.66, 1.08, 0.48);
/** Daniel's eye position when he stands behind the chair. */
const DANIEL_EYES = new Vector3(-0.25, 1.66, 0.5);

const WALK_SPEED = 1.4;

export function createShoulderSurfingHook(world: World): ScenarioHook {
  const daniel = world.npcs.get("npcDaniel");
  const scene = world.scene;

  // A second camera, placed at Daniel's eyes and aimed at the player's screen.
  const cutCamera = new FreeCamera("danielViewCamera", DANIEL_EYES.clone(), scene);
  cutCamera.setTarget(MONITOR);
  cutCamera.minZ = 0.05;
  cutCamera.fov = 0.8; // a little zoomed in, like someone peering

  function showPlayerView(): void {
    scene.activeCamera = world.player.camera;
  }

  function leave(): void {
    daniel?.stopWalking();
    daniel?.setVisible(false);
    showPlayerView();
  }

  return (event) => {
    if (!daniel) {
      return;
    }
    switch (event.type) {
      case "node":
        if (event.nodeId === "arrive") {
          daniel.setVisible(true);
          daniel.placeAt(START[0], START[1], 200);
          void daniel
            .walkTo(TO_THE_CHAIR, WALK_SPEED)
            .then(() => daniel.faceTowards(MONITOR.x, MONITOR.z));
        } else if (event.nodeId === "cut") {
          scene.activeCamera = cutCamera;
        } else {
          showPlayerView();
          if (!daniel.root.isEnabled()) {
            // Retrying after "type anyway": he is behind the chair again.
            daniel.setVisible(true);
            const [x, z] = TO_THE_CHAIR[TO_THE_CHAIR.length - 1];
            daniel.placeAt(x, z, 180);
            daniel.faceTowards(MONITOR.x, MONITOR.z);
          }
        }
        break;
      case "option":
        if (event.optionId === "step-back") {
          void daniel.walkTo([STEPPED_BACK], WALK_SPEED);
        } else if (event.optionId === "type-anyway") {
          void daniel.walkTo(AWAY, WALK_SPEED).then(() => daniel.setVisible(false));
        }
        break;
      case "finished":
      case "aborted":
        leave();
        break;
    }
  };
}
