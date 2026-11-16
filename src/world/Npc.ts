/**
 * Npc.ts — loads a rigged character and gives it idle / walk / talk animations.
 *
 * The avatars (Ready Player Me) come with a skeleton but no animations. The
 * animation clips live in separate small .glb files that contain only a skeleton
 * with the SAME bone names ("Hips", "Spine", "LeftArm", ...). "Retargeting" means
 * copying each clip onto our avatar by matching those bone names.
 *
 * Only bone ROTATIONS are copied. The clips' position tracks are skipped because
 * the clip files use centimetres while the avatars use metres; rotations have no
 * units, so they transfer safely. A side effect is that every clip plays "in
 * place": the game code moves the NPC across the floor itself.
 */
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

import type { ModelLibrary } from "./AssetLoader";
import type { NpcDef } from "./assetTypes";
import { normaliseBoneName } from "./boneNames";
import { boundsOf } from "./OfficeBuilder";

export type NpcAction = "idle" | "walk" | "talk";

const DEGREES_TO_RADIANS = Math.PI / 180;

export class Npc {
  readonly id: string;
  /** Move / rotate this node to move the whole character. */
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];

  private readonly actions = new Map<NpcAction, AnimationGroup>();
  private currentAction: NpcAction | null = null;

  /** Use `createNpc()` instead of calling this directly. */
  constructor(id: string, root: TransformNode, meshes: AbstractMesh[]) {
    this.id = id;
    this.root = root;
    this.meshes = meshes;
  }

  /** Names of the actions that have a working animation, for reporting. */
  get availableActions(): NpcAction[] {
    return [...this.actions.keys()];
  }

  addAction(action: NpcAction, group: AnimationGroup): void {
    this.actions.set(action, group);
  }

  /** Switches to an animation. A missing one falls back to idle (CLAUDE.md Section 4). */
  play(action: NpcAction): void {
    const wanted = this.actions.has(action) ? action : "idle";
    if (wanted === this.currentAction) {
      return;
    }
    if (this.currentAction) {
      this.actions.get(this.currentAction)?.stop();
    }
    this.actions.get(wanted)?.start(true); // true = loop
    this.currentAction = wanted;
  }

  setVisible(visible: boolean): void {
    this.root.setEnabled(visible);
  }

  /** Puts the character somewhere, standing still. `facingDegrees` 0 looks north (+z). */
  placeAt(x: number, z: number, facingDegrees: number): void {
    this.stopWalking();
    this.root.position.set(x, 0, z);
    this.root.rotation.y = facingDegrees * DEGREES_TO_RADIANS;
  }

  /** Turns the character to look at a point on the floor. */
  faceTowards(x: number, z: number): void {
    const position = this.root.position;
    this.root.rotation.y = Math.atan2(x - position.x, z - position.z);
  }

  /** Stops any walk in progress and returns to the idle animation. */
  stopWalking(): void {
    this.walkId += 1;
    this.play("idle");
  }

  /**
   * Walks through a list of [x, z] points in straight lines, playing the walk
   * animation, then stands idle. The animation clips play "in place", so this
   * method is what actually moves the character across the floor.
   *
   * @param speed metres per second (a relaxed walk is about 1.3).
   * @returns a promise that resolves on arrival, or as soon as the walk is replaced or stopped.
   */
  async walkTo(points: [number, number][], speed = 1.3): Promise<void> {
    const myWalk = ++this.walkId;
    const scene = this.root.getScene();
    const position = this.root.position;
    this.play("walk");

    for (const [targetX, targetZ] of points) {
      await new Promise<void>((resolve) => {
        // Move a little every frame until the point is reached.
        const observer = scene.onBeforeRenderObservable.add(() => {
          const finish = (): void => {
            scene.onBeforeRenderObservable.remove(observer);
            resolve();
          };
          if (myWalk !== this.walkId) {
            finish(); // another walk started, or stopWalking() was called
            return;
          }
          const dx = targetX - position.x;
          const dz = targetZ - position.z;
          const distance = Math.hypot(dx, dz);
          const seconds = Math.min(scene.getEngine().getDeltaTime() / 1000, MAX_STEP_SECONDS);
          const stride = speed * seconds;
          if (distance <= stride) {
            position.x = targetX;
            position.z = targetZ;
            finish();
            return;
          }
          this.root.rotation.y = Math.atan2(dx, dz); // face the way we are going
          position.x += (dx / distance) * stride;
          position.z += (dz / distance) * stride;
        });
      });
      if (myWalk !== this.walkId) {
        return;
      }
    }
    this.play("idle");
  }

  /** Increased by every new walk, so an older walk knows it has been replaced. */
  private walkId = 0;
}

/** A long pause between frames (tab in the background) must not make a character jump. */
const MAX_STEP_SECONDS = 0.1;

/**
 * Copies one animation clip onto a character.
 * @returns the new animation, or null if no bone names matched.
 */
function retarget(
  name: string,
  clip: AssetContainer,
  bonesByName: Map<string, TransformNode>,
  scene: Scene,
): AnimationGroup | null {
  const source = clip.animationGroups[0];
  if (!source) {
    return null;
  }
  const group = new AnimationGroup(name, scene);
  for (const track of source.targetedAnimations) {
    const bone = bonesByName.get(normaliseBoneName((track.target as TransformNode).name));
    if (bone && track.animation.targetProperty === "rotationQuaternion") {
      group.addTargetedAnimation(track.animation, bone);
    }
  }
  if (group.targetedAnimations.length === 0) {
    group.dispose();
    return null;
  }
  return group;
}

/**
 * Creates one NPC from assets.json. If the avatar model is missing the caller
 * gets null and should show a placeholder instead.
 */
export function createNpc(def: NpcDef, library: ModelLibrary, scene: Scene): Npc | null {
  const container = library.get(def.model);
  if (!container) {
    console.warn(`[SAERG] NPC "${def.id}": model "${def.model}" is missing.`);
    return null;
  }

  // Each NPC gets its own copy of the meshes, skeleton and (if recoloured) materials,
  // so Daniel and the courier can share one avatar file.
  const copy = container.instantiateModelsToScene((name) => name, Boolean(def.tint), {
    doNotInstantiate: true,
  });
  const root = new TransformNode(def.id, scene);
  for (const node of copy.rootNodes) {
    node.parent = root;
  }
  let meshes = root.getChildMeshes(false).filter((mesh) => mesh.getTotalVertices() > 0);

  // Characters bend and move, so Babylon must not hide them based on their
  // original (T-pose) bounding box.
  meshes.forEach((mesh) => (mesh.alwaysSelectAsActiveMesh = true));

  // Optional: hide some parts (e.g. glasses) and recolour others (e.g. a uniform).
  for (const word of def.hideMaterials ?? []) {
    meshes.filter((mesh) => mesh.material?.name.includes(word)).forEach((mesh) => mesh.dispose());
  }
  meshes = meshes.filter((mesh) => !mesh.isDisposed());
  for (const tint of def.tint ?? []) {
    for (const mesh of meshes) {
      if (mesh.material?.name.includes(tint.material)) {
        const material = mesh.material as PBRMaterial;
        // Removing the texture and setting a flat colour gives a clean "uniform" look.
        material.albedoTexture = null;
        material.albedoColor = Color3.FromHexString(tint.color).toLinearSpace();
      }
    }
  }

  const npc = new Npc(def.id, root, meshes);

  // Index the skeleton's nodes by their normalised name for retargeting.
  const bonesByName = new Map<string, TransformNode>();
  for (const node of root.getChildTransformNodes(false)) {
    bonesByName.set(normaliseBoneName(node.name), node);
  }

  for (const action of ["idle", "walk", "talk"] as NpcAction[]) {
    const clip = library.get(def.animations[action]);
    const group = clip ? retarget(`${def.id}_${action}`, clip, bonesByName, scene) : null;
    if (group) {
      npc.addAction(action, group);
    } else {
      console.warn(`[SAERG] NPC "${def.id}" has no "${action}" animation. Idle will be used.`);
    }
  }

  // Optional prop attached to a bone (the courier's parcel).
  const carryModel = def.carry ? library.get(def.carry.model) : undefined;
  const carryBone = def.carry ? bonesByName.get(def.carry.bone) : undefined;
  if (def.carry && carryModel && carryBone) {
    const prop = carryModel.instantiateModelsToScene((name) => name, false, {
      doNotInstantiate: true,
    });
    const propMeshes = prop.rootNodes.flatMap((node) => node.getChildMeshes(false));
    const { min, max } = boundsOf(propMeshes);
    const size = max.subtract(min);

    // Centre the prop on a holder node, scale it to real size, then pin the holder to the bone.
    const holder = new TransformNode(`${def.id}_carried`, scene);
    for (const node of prop.rootNodes as TransformNode[]) {
      node.position.subtractInPlace(min.add(max).scale(0.5));
      node.parent = holder;
    }
    holder.scaling.setAll(def.carry.fitSize / Math.max(size.x, size.y, size.z));
    holder.parent = carryBone;
    holder.position.set(...def.carry.offset);
    // The bone's own scale (some rigs use 0.01) must not shrink the prop.
    const boneScale = carryBone.absoluteScaling;
    holder.scaling.divideInPlace(boneScale);
    holder.position.divideInPlace(boneScale);
  }

  root.position.set(...def.position);
  root.rotation.y = def.rotationY * DEGREES_TO_RADIANS;
  npc.play("idle");
  return npc;
}
