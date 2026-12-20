/**
 * consequences/index.ts — which scene plays which scenario's consequence.
 *
 * Scenes that use the 3D world (baiting, tailgating, shoulder surfing) get the
 * world; without it (in tests) they draw everything in the panel instead.
 */
import type { World } from "../../world/createWorld";
import { createBaitingScene } from "./baiting";
import type { ConsequenceScenarioId } from "./beats";
import { createPhishingScene } from "./phishing";
import type { SceneFactory } from "./scene";
import { createShoulderSurfingScene } from "./shoulderSurfing";
import { createSmishingScene } from "./smishing";
import { createTailgatingScene } from "./tailgating";
import { createVishingScene } from "./vishing";

export function createConsequenceScenes(
  world: World | null,
): Record<ConsequenceScenarioId, SceneFactory> {
  return {
    phishing: () => createPhishingScene(),
    baiting: () => createBaitingScene(world),
    tailgating: () => createTailgatingScene(world),
    smishing: () => createSmishingScene(),
    vishing: () => createVishingScene(),
    shoulderSurfing: () => createShoulderSurfingScene(world),
  };
}
