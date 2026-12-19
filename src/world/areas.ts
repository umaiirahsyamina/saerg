/**
 * areas.ts — switches between the two places the game is played in:
 *
 *   "office"  Day 1 (and the intro and tutorial)
 *   "pantry"  Day 2, a separate room placed 20 m east of the office
 *
 * Only the area the player is in is switched on. The other one could not be
 * seen anyway (walls are in the way), but Babylon.js would still spend time on
 * it every frame, so switching it off keeps the frame rate up on laptops.
 *
 * Some office objects are switched off by the scenarios themselves (the spot where
 * the USB drive was found, for example). So when the office is switched off, each
 * object's own on/off state is remembered and put back exactly when it returns.
 */
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

import type { PlacedObject } from "./OfficeBuilder";

export type AreaName = "office" | "pantry";

export interface AreaSwitch {
  readonly current: AreaName;
  show(area: AreaName): void;
}

export function createAreaSwitch(objects: Map<string, PlacedObject>): AreaSwitch {
  // One entry per node: several logical IDs can share a node ("laptop" is part of "playerDesk").
  const roots = new Map<TransformNode, AreaName>();
  for (const object of objects.values()) {
    if (!roots.has(object.root)) {
      roots.set(object.root, object.def.area ?? "office");
    }
  }
  /** On/off state of each node at the moment its area was switched off. */
  const remembered = new Map<TransformNode, boolean>();
  let current: AreaName = "office";

  function setArea(area: AreaName, on: boolean): void {
    for (const [root, rootArea] of roots) {
      if (rootArea !== area) {
        continue;
      }
      if (on) {
        root.setEnabled(remembered.get(root) ?? true);
      } else {
        remembered.set(root, root.isEnabled(false));
        root.setEnabled(false);
      }
    }
  }

  // The game opens in the office.
  setArea("pantry", false);

  return {
    get current(): AreaName {
      return current;
    },
    show(area: AreaName): void {
      if (area === current) {
        return;
      }
      setArea(current, false);
      setArea(area, true);
      current = area;
    },
  };
}
