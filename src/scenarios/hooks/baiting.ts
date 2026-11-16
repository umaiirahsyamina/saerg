/**
 * hooks/baiting.ts — Scenario 4: carrying the USB drive (CLAUDE.md Section 8.5).
 *
 * When the player takes the drive, it leaves the floor and is shown in the
 * lower right of the view, as if held in the hand. A marker appears on the
 * floor where it was found, so it can be put back. When the scenario ends the
 * drive is either gone (handed to IT) or back on the floor.
 */
import type { World } from "../../world/createWorld";
import type { ScenarioHook } from "./index";

/** Where the carried drive sits relative to the camera: right, down, forward (metres). */
const HELD_POSITION = { x: 0.2, y: -0.17, z: 0.5 };
/** How the carried drive is turned, in radians, so its label side faces the player. */
const HELD_ROTATION = { x: 0.4, y: 0.6, z: 0 };

export function createBaitingHook(world: World): ScenarioHook {
  const usb = world.objects.get("usbDrive");
  const spot = world.objects.get("usbSpot");
  if (!usb) {
    return () => {};
  }

  // Remember where the drive lies on the floor so it can be put back exactly.
  const floorPosition = usb.root.position.clone();
  const floorRotation = usb.root.rotation.clone();

  function pickUp(): void {
    if (!usb) return;
    usb.root.parent = world.player.camera; // from now on it moves with the player's view
    usb.root.position.set(HELD_POSITION.x, HELD_POSITION.y, HELD_POSITION.z);
    usb.root.rotation.set(HELD_ROTATION.x, HELD_ROTATION.y, HELD_ROTATION.z);
    usb.root.setEnabled(true);
    // A held item must not be something the player can "look at and press E".
    world.interactables.setInteractive("usbDrive", false);
    spot?.root.setEnabled(true);
  }

  function putOnFloor(): void {
    if (!usb) return;
    usb.root.parent = null;
    usb.root.position.copyFrom(floorPosition);
    usb.root.rotation.copyFrom(floorRotation);
    spot?.root.setEnabled(false);
  }

  return (event) => {
    switch (event.type) {
      case "node":
        // "carrying" is entered after taking the drive, and again for a retry.
        if (event.nodeId === "carrying") {
          pickUp();
        }
        break;
      case "finished":
        putOnFloor();
        // Safe: IT has the drive now. Partly safe: it is back where it was found.
        usb.root.setEnabled(event.outcome !== "safe");
        break;
      case "aborted":
        // The scenario was abandoned: everything goes back to the start.
        putOnFloor();
        usb.root.setEnabled(true);
        world.interactables.setInteractive("usbDrive", true);
        break;
    }
  };
}
