/**
 * OfficeBuilder.ts — places every entry of the "objects" list in assets.json.
 *
 * For each object it:
 *   1. makes a copy of the model (or builds a simple shape in code),
 *   2. throws away the parts that are not wanted (`region` / `nodes`),
 *   3. moves the copy so its anchor point sits on the origin of a new "holder" node,
 *   4. scales, rotates and positions the holder.
 *
 * Collisions are added afterwards by colliders.ts.
 *
 * Working through a holder node means the position in assets.json always refers
 * to the same sensible point (the centre of the object's base), no matter how
 * strangely the original model file was centred or scaled.
 */
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Material } from "@babylonjs/core/Materials/material";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";

import type { ModelLibrary } from "./AssetLoader";
import { assetUrl } from "./AssetLoader";
import type { AssetsFile, ObjectDef, Region, Vec3Tuple } from "./assetTypes";
import {
  createAirConditioner,
  createBoard,
  createExtinguisher,
  createLaptop,
  createMarker,
  createPanel,
  createPhone,
  createPlaceholderBox,
  createPoster,
} from "./builtins";

/** An object after it has been placed in the scene. */
export interface PlacedObject {
  id: string;
  def: ObjectDef;
  /** The node to move if the whole object has to move. */
  root: TransformNode;
  /** The visible meshes that make up this object. */
  meshes: AbstractMesh[];
  /** Animations that came with the model (e.g. the spinning alarm light). Stopped by default. */
  animationGroups: AnimationGroup[];
}

const DEGREES_TO_RADIANS = Math.PI / 180;

/** Colour of the box shown when a model file is missing. Deliberately loud. */
const MISSING_MODEL_COLOR = "#B0306A";

/** With a `region`, ignore huge meshes such as the kit's 22 m display floor. */
const MAX_REGION_MESH_SIZE = 6;

/** The smallest box that contains all the given meshes, in world coordinates. */
export function boundsOf(meshes: AbstractMesh[]): { min: Vector3; max: Vector3 } {
  let min = new Vector3(Infinity, Infinity, Infinity);
  let max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    min = Vector3.Minimize(min, box.minimumWorld);
    max = Vector3.Maximize(max, box.maximumWorld);
  }
  return { min, max };
}

/** True if the mesh, or any node above it in the hierarchy, has a matching name. */
function nameMatches(mesh: AbstractMesh, pattern: RegExp): boolean {
  for (let node: Node | null = mesh; node; node = node.parent) {
    if (pattern.test(node.name)) {
      return true;
    }
  }
  return false;
}

/** True if the centre of the mesh lies inside the region (and the mesh is not enormous). */
function insideRegion(mesh: AbstractMesh, region: Region): boolean {
  mesh.computeWorldMatrix(true);
  const box = mesh.getBoundingInfo().boundingBox;
  const centre = box.centerWorld;
  const size = box.maximumWorld.subtract(box.minimumWorld);
  return (
    centre.x >= region.minX &&
    centre.x <= region.maxX &&
    centre.z >= region.minZ &&
    centre.z <= region.maxZ &&
    Math.max(size.x, size.z) <= MAX_REGION_MESH_SIZE
  );
}

/** Applies position and rotation from assets.json to a holder node. */
function applyPlacement(holder: TransformNode, def: ObjectDef): void {
  const [x, y, z] = def.position ?? [0, 0, 0];
  const [rx, ry, rz] = def.rotation ?? [0, 0, 0];
  holder.position.set(x, y, z);
  holder.rotation.set(rx * DEGREES_TO_RADIANS, ry * DEGREES_TO_RADIANS, rz * DEGREES_TO_RADIANS);
}

/** Copies a model out of the library and places it. Returns null if the model is missing. */
function placeModel(def: ObjectDef, library: ModelLibrary, scene: Scene): PlacedObject | null {
  const container = def.model ? library.get(def.model) : undefined;
  if (!container) {
    return null;
  }

  // 1. Copy. "doNotInstantiate" gives ordinary clones, which share the original's
  //    geometry in memory but can be changed (hidden, highlighted) one by one.
  const copy = container.instantiateModelsToScene((name) => name, false, {
    doNotInstantiate: true,
  });
  copy.animationGroups.forEach((group) => group.stop());

  const copiedRoots = copy.rootNodes as TransformNode[];
  let meshes = copiedRoots
    .flatMap((root) => root.getChildMeshes(false))
    .filter((mesh) => mesh.getTotalVertices() > 0);

  // 2. Keep only the wanted parts.
  const pattern = def.nodes ? new RegExp(def.nodes) : null;
  const wanted = meshes.filter(
    (mesh) =>
      (!def.region || insideRegion(mesh, def.region)) && (!pattern || nameMatches(mesh, pattern)),
  );
  meshes.filter((mesh) => !wanted.includes(mesh)).forEach((mesh) => mesh.dispose());
  meshes = wanted;

  // 3. Find the anchor point and move the copy so that point is on the origin.
  const { min, max } = boundsOf(meshes);
  let anchor: Vector3;
  if (Array.isArray(def.anchor)) {
    anchor = Vector3.FromArray(def.anchor as Vec3Tuple);
  } else if (def.anchor === "center") {
    anchor = min.add(max).scale(0.5);
  } else {
    anchor = new Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
  }

  const holder = new TransformNode(def.id, scene);
  for (const root of copiedRoots) {
    root.position.subtractInPlace(anchor);
    root.parent = holder;
  }

  // 4. Scale, rotate, position.
  if (def.fitSize) {
    const size = max.subtract(min);
    holder.scaling.setAll(def.fitSize / Math.max(size.x, size.y, size.z));
  }
  applyPlacement(holder, def);

  if (def.materialTints) {
    tintMaterials(def, scene);
  }

  if (def.doubleSided) {
    for (const mesh of meshes) {
      if (mesh.material) {
        mesh.material.backFaceCulling = false;
      }
    }
  }

  return { id: def.id, def, root: holder, meshes, animationGroups: copy.animationGroups };
}

/** The colour slot of a material: albedoColor (glTF / PBR) or diffuseColor (standard). */
type Colourable = { albedoColor?: Color3; diffuseColor?: Color3 };

/** Sets a material's base colour, which is multiplied with its texture. */
function setBaseColour(material: Material, hex: string): void {
  const colourable = material as unknown as Colourable;
  const colour = Color3.FromHexString(hex);
  if (colourable.albedoColor) {
    colourable.albedoColor = colour;
  } else if (colourable.diffuseColor) {
    colourable.diffuseColor = colour;
  }
}

/** Applies a model's `materialTints` (e.g. darker pantry walls). */
function tintMaterials(def: ObjectDef, scene: Scene): void {
  for (const [name, hex] of Object.entries(def.materialTints ?? {})) {
    const material = scene.getMaterialByName(name);
    if (material) {
      setBaseColour(material, hex);
    } else {
      console.warn(`[OfficeBuilder] ${def.id}: no material "${name}" to tint.`);
    }
  }
}

/**
 * Gives a panel a copy of a material from a loaded model (named in
 * `materialFrom`), so a wall added in code looks like the model's own walls.
 *
 * Every face of a code-made box is mapped to the whole texture once, so the
 * texture copy is tiled to keep the same pattern size as on the model:
 * repeats across = panel length / metres per repeat.
 */
function copyModelMaterial(holder: TransformNode, def: ObjectDef, scene: Scene): void {
  const source = scene.getMaterialByName(def.materialFrom ?? "");
  if (!source) {
    console.warn(
      `[OfficeBuilder] ${def.id}: material "${def.materialFrom}" not found; using its colour instead.`,
    );
    return;
  }
  const [width, height, depth] = def.panelSize ?? [1, 1, 1];
  const [repeatWidth, repeatHeight] = def.textureRepeat ?? [width, height];
  // The big faces decide the tiling. An upright wall runs along x or z
  // (whichever is longer) and up its height. A flat panel such as a ceiling
  // (thinner than it is wide or deep) spreads over its width and depth.
  const isFlat = height < Math.min(width, depth);
  const across = isFlat ? width : Math.max(width, depth);
  const up = isFlat ? depth : height;

  const material = source.clone(`${def.id}_mat`);
  if (!material) {
    return;
  }
  // glTF models use PBR materials (albedoTexture); plain ones use diffuseTexture.
  const textured = material as unknown as {
    albedoTexture?: BaseTexture | null;
    diffuseTexture?: BaseTexture | null;
  };
  for (const slot of ["albedoTexture", "diffuseTexture"] as const) {
    const texture = textured[slot];
    if (texture instanceof Texture) {
      const tiled = texture.clone();
      tiled.wrapU = Texture.WRAP_ADDRESSMODE;
      tiled.wrapV = Texture.WRAP_ADDRESSMODE;
      tiled.uScale = across / repeatWidth;
      tiled.vScale = up / repeatHeight;
      textured[slot] = tiled;
    }
  }
  if (def.tint) {
    setBaseColour(material, def.tint);
  }
  for (const mesh of holder.getChildMeshes(false)) {
    mesh.material = material;
  }
}

/** Builds one of the simple code-made objects, or a labelled box. */
function placeBuiltin(def: ObjectDef, assets: AssetsFile, scene: Scene): PlacedObject {
  let holder: TransformNode;
  if (def.builtin === "phone") {
    holder = createPhone(def.id, scene);
  } else if (def.builtin === "marker") {
    holder = createMarker(def.id, scene);
  } else if (def.builtin === "board") {
    holder = createBoard(
      def.id,
      def.boardStyle ?? "whiteboard",
      def.size ?? [1.6, 0.9],
      def.lines ?? [],
      scene,
      def.variant,
    );
  } else if (def.builtin === "aircon") {
    holder = createAirConditioner(def.id, scene);
  } else if (def.builtin === "laptop") {
    holder = createLaptop(def.id, scene);
  } else if (def.builtin === "panel") {
    holder = createPanel(def.id, def.panelSize ?? [1, 1, 1], def.color, scene);
    if (def.materialFrom) {
      copyModelMaterial(holder, def, scene);
    }
  } else if (def.builtin === "extinguisher") {
    holder = createExtinguisher(def.id, scene);
  } else if (def.builtin === "poster") {
    const file = def.texture ? assets.textures[def.texture] : undefined;
    const url = file ? assetUrl(assets.paths.textures, file) : undefined;
    holder = createPoster(def.id, def.size ?? [0.85, 1.2], url, scene);
  } else {
    // Either an intended placeholder, or a model that failed to load.
    const placeholder = def.placeholder ?? {
      size: [0.5, 0.5, 0.5] as Vec3Tuple,
      color: MISSING_MODEL_COLOR,
      label: def.id,
    };
    holder = createPlaceholderBox(def.id, placeholder, scene);
  }
  applyPlacement(holder, def);
  return {
    id: def.id,
    def,
    root: holder,
    meshes: holder.getChildMeshes(false),
    animationGroups: [],
  };
}

/**
 * Places every object in assets.json and returns them by ID.
 * Objects are processed in file order, so an object must be listed
 * before the `partOf` / `aliasOf` entries that refer to it.
 */
export function buildOffice(
  scene: Scene,
  assets: AssetsFile,
  library: ModelLibrary,
): Map<string, PlacedObject> {
  const placed = new Map<string, PlacedObject>();

  for (const def of assets.objects) {
    let object: PlacedObject | null = null;

    if (def.aliasOf) {
      // Another name for an object that already exists.
      const target = placed.get(def.aliasOf);
      object = target ? { ...target, id: def.id, def } : null;
    } else if (def.partOf) {
      // Some of the meshes of an object that already exists.
      const owner = placed.get(def.partOf);
      const pattern = new RegExp(def.nodes ?? "$^");
      const meshes = owner?.meshes.filter((mesh) => nameMatches(mesh, pattern)) ?? [];
      if (owner && meshes.length > 0) {
        object = { id: def.id, def, root: owner.root, meshes, animationGroups: [] };
      }
    } else if (def.model) {
      object = placeModel(def, library, scene);
      if (object && object.meshes.length === 0) {
        object.root.dispose();
        object = null;
      }
    } else {
      object = placeBuiltin(def, assets, scene);
    }

    if (!object) {
      console.warn(`[SAERG] No geometry for "${def.id}". Using a labelled placeholder box.`);
      object = placeBuiltin({ ...def, builtin: undefined }, assets, scene);
    }

    if (def.hidden) {
      object.root.setEnabled(false); // shown later by a scenario hook
    }
    placed.set(def.id, object);
  }

  // Performance: tell Babylon.js that static objects never move, so it can stop
  // recalculating their position every frame.
  for (const object of placed.values()) {
    if (!object.def.movable && !object.def.aliasOf && !object.def.partOf) {
      object.meshes.forEach((mesh) => mesh.freezeWorldMatrix());
    }
  }

  return placed;
}

/**
 * Performance: "freezes" the materials of objects that never change, so
 * Babylon.js stops re-checking them every frame (CLAUDE.md Section 2).
 * Call this only once everything has loaded: a frozen material would not
 * notice a texture that finished loading afterwards.
 * Highlights still work, because they are drawn per mesh, not by the material.
 */
export function freezeStaticMaterials(objects: Map<string, PlacedObject>): number {
  const frozen = new Set<unknown>();
  for (const object of objects.values()) {
    if (object.def.movable || object.def.aliasOf || object.def.partOf) {
      continue;
    }
    for (const mesh of object.meshes) {
      const material = mesh.material;
      if (material && !frozen.has(material)) {
        material.freeze();
        frozen.add(material);
      }
    }
  }
  return frozen.size;
}
