/**
 * hooks/index.ts — the 3D side of the scenarios (CLAUDE.md Section 9).
 *
 * The ScenarioRunner announces what is happening ("node carrying entered",
 * "option hold chosen", "finished"). A hook is a small function that reacts to
 * those announcements in the 3D office: it moves an NPC, puts the USB drive in
 * the player's hand, or cuts the camera.
 *
 * Hooks contain NO game rules. They never decide an outcome; they only make
 * what the runner has already decided visible.
 */
import type { World } from "../../world/createWorld";
import type { ScenarioEvent } from "../types";
import { createBaitingHook } from "./baiting";
import { createShoulderSurfingHook } from "./shoulderSurfing";
import { createTailgatingHook } from "./tailgating";

/** Reacts to one scenario's events. */
export type ScenarioHook = (event: ScenarioEvent) => void;

/** Returns one function that passes each event to the hook of its scenario. */
export function createWorldHooks(world: World): ScenarioHook {
  const hooks: Record<string, ScenarioHook> = {
    baiting: createBaitingHook(world),
    tailgating: createTailgatingHook(world),
    shoulderSurfing: createShoulderSurfingHook(world),
  };
  return (event) => hooks[event.scenarioId]?.(event);
}
