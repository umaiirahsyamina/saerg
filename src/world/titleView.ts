/**
 * titleView.ts — the slow camera pan behind the title screen.
 *
 * While the title screen is open, the office shows through it. The camera
 * stands in a corner of the office and turns slowly from side to side, so the
 * player sees where the game takes place before it starts.
 *
 * With "reduce motion" switched on in the operating system, the camera stays
 * still.
 */
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

import type { PlayerController } from "./PlayerController";

/** Where the camera stands: the corner by the printer. */
const VIEW_POSITION = new Vector3(3.6, 0, -3.3);
/** The point it looks at, in the middle of the turn: the desks, the 997 poster and the exit door. */
const VIEW_TARGET = new Vector3(-2, 1.1, 2.5);
/** How far it turns to each side, in radians (about 12 degrees). */
const TURN_ANGLE = 0.21;
/** Seconds for one full turn left and back. */
const TURN_SECONDS = 40;

/**
 * Starts the pan. Returns a function that stops it.
 * The player cannot move during the title screen, so the camera is free to use.
 */
export function startTitleView(
  scene: Scene,
  player: PlayerController,
  reduceMotion: boolean,
): () => void {
  const toTarget = VIEW_TARGET.subtract(VIEW_POSITION);
  const distance = Math.hypot(toTarget.x, toTarget.z);
  const middleAngle = Math.atan2(toTarget.x, toTarget.z);

  /** Points the camera `angle` radians to the side of the middle target. */
  function lookAt(angle: number): void {
    const yaw = middleAngle + angle;
    const target = new Vector3(
      VIEW_POSITION.x + Math.sin(yaw) * distance,
      VIEW_TARGET.y,
      VIEW_POSITION.z + Math.cos(yaw) * distance,
    );
    player.teleport(VIEW_POSITION, target);
  }

  lookAt(0);
  if (reduceMotion) {
    return () => undefined;
  }

  let seconds = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    seconds += scene.getEngine().getDeltaTime() / 1000;
    lookAt(Math.sin((seconds / TURN_SECONDS) * Math.PI * 2) * TURN_ANGLE);
  });
  return () => scene.onBeforeRenderObservable.remove(observer);
}
