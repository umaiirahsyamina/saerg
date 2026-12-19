/**
 * hooks/tailgating.ts — Scenario 5: the courier at the server-room door
 * (CLAUDE.md Section 8.6).
 *
 *   - the badge reader flashes green when the player taps their badge,
 *   - the courier walks up the aisle carrying a parcel and stops by the player,
 *   - "Refuse": he walks off quickly,
 *   - "Hold the door": he walks to the door and goes through.
 */
import { Color3 } from "@babylonjs/core/Maths/math.color";

import type { World } from "../../world/createWorld";
import type { ScenarioHook } from "./index";

/** Floor points [x, z] in room coordinates (see assets.json). */
const START: [number, number] = [0, -1.5]; // in the corridor between the desk pods
/** Up the corridor to beside the player at the badge reader. */
const TO_THE_DOOR: [number, number][] = [
  [0, 2.9],
  [0.6, 3.2],
];
const BY_THE_DOOR = TO_THE_DOOR[TO_THE_DOOR.length - 1];
const THROUGH_THE_DOOR: [number, number] = [0, 3.75];
/** Back down the corridor to the exit door. */
const AWAY: [number, number][] = [
  [0, 2.9],
  [0, -1.5],
  [0.3, -3.5],
];

const WALK_SPEED = 1.4;
const HURRY_SPEED = 2.3;
const READER_GREEN = Color3.FromHexString("#4CC38A");
const READER_FLASH_MS = 2500;

export function createTailgatingHook(world: World): ScenarioHook {
  const courier = world.npcs.get("npcCourier");
  const reader = world.objects.get("badgeReader");

  /** Tints the badge reader green for a moment: "badge accepted". */
  function flashReader(): void {
    for (const mesh of reader?.meshes ?? []) {
      mesh.renderOverlay = true;
      mesh.overlayColor = READER_GREEN;
      mesh.overlayAlpha = 0.6;
    }
    window.setTimeout(() => {
      reader?.meshes.forEach((mesh) => (mesh.renderOverlay = false));
    }, READER_FLASH_MS);
  }

  /** The courier turns to face wherever the player is standing. */
  function facePlayer(): void {
    const player = world.player.camera.position;
    courier?.faceTowards(player.x, player.z);
  }

  function leave(): void {
    courier?.stopWalking();
    courier?.setVisible(false);
  }

  return (event) => {
    if (!courier) {
      return;
    }
    switch (event.type) {
      case "node":
        if (event.nodeId === "arrive") {
          flashReader();
          courier.setVisible(true);
          courier.placeAt(START[0], START[1], 0);
          void courier.walkTo(TO_THE_DOOR, WALK_SPEED).then(facePlayer);
        } else if (event.nodeId === "asked" && !courier.root.isEnabled()) {
          // Retrying from the second set of options: he is still standing there.
          courier.setVisible(true);
          courier.placeAt(BY_THE_DOOR[0], BY_THE_DOOR[1], 0);
          facePlayer();
        }
        break;
      case "option":
        if (event.optionId.startsWith("refuse")) {
          // "Okay, okay, no need to call anyone." He hurries off.
          void courier.walkTo(AWAY, HURRY_SPEED).then(() => courier.setVisible(false));
        } else if (event.optionId.startsWith("hold")) {
          void courier.walkTo([THROUGH_THE_DOOR], WALK_SPEED).then(() => courier.setVisible(false));
        }
        break;
      case "finished":
      case "aborted":
        leave();
        break;
    }
  };
}
