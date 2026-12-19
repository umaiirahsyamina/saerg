/**
 * hooks/shoulderSurfing.ts — Day 2, scenario 3: Daniel behind the player at the
 * pantry's breakfast bar (CLAUDE.md Section 8.7).
 *
 *   - Daniel comes in through the pantry door and stands close behind the player's stool,
 *   - a short CAMERA CUT shows the screen from his eye line: what he can see,
 *   - "Step back": he moves away; "Type anyway": he has what he came for and leaves.
 *
 * The pantry has no window behind the bar, so the "reflection in the window" from
 * the specification is not shown; the cut shows his line of sight only.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import type { World } from "../../world/createWorld";
import type { ScenarioHook } from "./index";

/** Floor points [x, z] in world coordinates (the pantry is around x = 20, see assets.json). */
const START: [number, number] = [22.6, 1.2]; // by the fridge-side corner, as if from the coffee machine
/** Across the pantry to just behind the player's stool at the breakfast bar. */
const TO_THE_CHAIR: [number, number][] = [
  [21.9, -0.3],
  [21.45, -1.15],
];
const STEPPED_BACK: [number, number] = [22.3, 0.2];
const AWAY: [number, number][] = [
  [21.9, -0.9],
  [21.5, -1.95], // out through the pantry door
];
/** The laptop screen on the bar, which Daniel looks at. */
const MONITOR = new Vector3(20.15, 1.0, -1.6);
/** Daniel's eye position when he stands behind the stool. */
// (A little in front of where he stands, so the camera is not inside his own head.)
const DANIEL_EYES = new Vector3(21.15, 1.62, -1.26);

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
          daniel.placeAt(START[0], START[1], 200); // facing the bar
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
