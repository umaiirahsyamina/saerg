/**
 * createWorld.ts — builds the whole 3D world in order:
 *
 *   scene → download models (with progress) → lights → office objects → collision boxes → NPCs
 *         → player → interactables
 *
 * It returns everything later milestones need to drive the game.
 */
import type { Engine } from "@babylonjs/core/Engines/engine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";

import assetsJson from "../data/assets.json";
import { loadAllModels } from "./AssetLoader";
import type { AssetsFile } from "./assetTypes";
import { createColliders } from "./colliders";
import { Interactables } from "./Interactables";
import { createLighting, type OfficeLights } from "./lighting";
import { createNpc, type Npc } from "./Npc";
import { buildOffice, type PlacedObject } from "./OfficeBuilder";
import { PlayerController } from "./PlayerController";

// The JSON file is checked against the AssetsFile shape by tests/assets.test.ts.
const assets = assetsJson as unknown as AssetsFile;

export interface World {
  scene: Scene;
  player: PlayerController;
  lights: OfficeLights;
  /** Placed objects by logical ID ("laptop", "usbDrive", ...). */
  objects: Map<string, PlacedObject>;
  /** NPCs by logical ID ("npcAina", ...). */
  npcs: Map<string, Npc>;
  interactables: Interactables;
}

/** Where the player stands when the world opens: just inside the exit door, looking in. */
const START_POSITION = new Vector3(0, 0, -2.9);
const START_LOOK_AT = new Vector3(-1.5, 1.2, 1.5);

/**
 * @param onProgress called with 0–1 while the models download.
 */
export async function createWorld(
  engine: Engine,
  canvas: HTMLCanvasElement,
  onProgress: (fraction: number) => void,
): Promise<World> {
  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString("#0F1419FF");

  const library = await loadAllModels(scene, assets, onProgress);

  const lights = createLighting(scene);
  const objects = buildOffice(scene, assets, library);
  createColliders(scene, objects.values());

  const npcs = new Map<string, Npc>();
  for (const def of assets.npcs) {
    const npc = createNpc(def, library, scene);
    if (npc) {
      npcs.set(def.id, npc);
    }
  }

  const player = new PlayerController(scene, canvas);
  player.teleport(START_POSITION, START_LOOK_AT);
  scene.activeCamera = player.camera;

  const interactables = new Interactables(scene, player.camera, objects.values());

  return { scene, player, lights, objects, npcs, interactables };
}
