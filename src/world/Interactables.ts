/**
 * Interactables.ts — "look at something and press E".
 *
 * Every frame a ray (an invisible straight line) is cast from the centre of the
 * screen. If the first thing it hits within reach is an interactable object:
 *   - the object gets an amber tint,
 *   - the crosshair turns into a hand and the prompt "E · ..." appears beside it,
 *   - pressing E or the left mouse button triggers the object's action.
 *
 * Small objects (USB drive, phone, keypads) get an invisible, slightly larger
 * "hit box" so the player does not need pixel-perfect aim.
 *
 * This file only finds and reports interactions. What an interaction DOES is
 * decided by whoever listens to `onInteract` (the scenario code in later milestones).
 */
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Scene } from "@babylonjs/core/scene";
// Side-effect imports: ray picking, and the tinted "overlay" used as the highlight.
import "@babylonjs/core/Culling/ray";
import "@babylonjs/core/Rendering/outlineRenderer";

import { boundsOf, type PlacedObject } from "./OfficeBuilder";

/** How far the player can reach, in metres. */
const REACH = 2.4;

/** Highlight colour: the UI accent amber (#F2A93B). */
const HIGHLIGHT_COLOR = Color3.FromHexString("#F2A93B");
const HIGHLIGHT_STRENGTH = 0.35;

/** What the UI needs to know about the object under the crosshair. */
export interface InteractTarget {
  id: string;
  prompt: string;
  /** Where to draw the prompt, in CSS pixels from the top-left of the canvas. */
  screenX: number;
  screenY: number;
}

interface Interactable {
  object: PlacedObject;
  prompt: string;
  /** The mesh the ray actually hits (the invisible hit box). */
  hitBox: AbstractMesh;
}

export class Interactables {
  /** Called every frame with the current target, or null when looking at nothing. */
  onTargetChange: (target: InteractTarget | null) => void = () => {};
  /** Called when the player presses E / clicks while looking at an object. */
  onInteract: (id: string) => void = () => {};
  /** Set to false to switch all interaction off (e.g. while an overlay is open). */
  enabled = true;

  private readonly byHitBox = new Map<AbstractMesh, Interactable>();
  private current: Interactable | null = null;
  /** An object that pulses to draw attention (the next scenario's target). */
  private glowing: Interactable | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
    objects: Iterable<PlacedObject>,
  ) {
    for (const object of objects) {
      if (object.def.interact && !object.def.aliasOf) {
        this.register(object);
      }
    }
    scene.onBeforeRenderObservable.add(() => this.update());
    this.listenForInput();
  }

  /**
   * Makes an object pulse amber to draw the player's eye (a buzzing phone, a
   * new email, a USB drive on the floor). Pass null to stop.
   */
  setGlow(objectId: string | null): void {
    const next = [...this.byHitBox.values()].find((entry) => entry.object.id === objectId) ?? null;
    if (this.glowing && this.glowing !== next && this.glowing !== this.current) {
      this.setHighlight(this.glowing, false);
    }
    this.glowing = next;
  }

  /** Creates the invisible hit box around an object and remembers it. */
  private register(object: PlacedObject): void {
    const { min, max } = boundsOf(object.meshes);
    const minSize = object.def.interact?.minHitSize ?? 0;
    const size = max.subtract(min);

    const hitBox = CreateBox(
      `${object.id}_hitBox`,
      {
        width: Math.max(size.x, minSize) + 0.02,
        height: Math.max(size.y, minSize) + 0.02,
        depth: Math.max(size.z, minSize) + 0.02,
      },
      this.scene,
    );
    hitBox.position = min.add(max).scale(0.5);
    hitBox.isVisible = false;
    // Keep the hit box attached to the object so it follows if the object is moved later.
    hitBox.setParent(object.root);

    this.byHitBox.set(hitBox, {
      object,
      prompt: object.def.interact?.prompt ?? object.id,
      hitBox,
    });
  }

  private listenForInput(): void {
    window.addEventListener("keydown", (event) => {
      if (event.code === "KeyE" && !event.repeat) {
        this.interact();
      }
    });
    // Left click interacts too, but only once the mouse is captured: the very
    // first click on the game is the one that captures it.
    this.scene
      .getEngine()
      .getRenderingCanvas()
      ?.addEventListener("mousedown", (event) => {
        if (event.button === 0 && document.pointerLockElement) {
          this.interact();
        }
      });
  }

  private interact(): void {
    if (this.enabled && this.current) {
      this.onInteract(this.current.object.id);
    }
  }

  /** Runs once per frame: find what is under the crosshair. */
  private update(): void {
    let found: Interactable | null = null;

    if (this.enabled) {
      const ray = this.camera.getForwardRay(REACH);
      // Consider visible scenery (which can block the view) and our invisible hit boxes.
      const hit = this.scene.pickWithRay(
        ray,
        (mesh) =>
          mesh.isEnabled() && mesh.isPickable && (mesh.isVisible || this.byHitBox.has(mesh)),
      );
      found = hit?.pickedMesh ? (this.byHitBox.get(hit.pickedMesh) ?? null) : null;
    }

    if (found !== this.current) {
      this.setHighlight(this.current, false);
      this.setHighlight(found, true);
      this.current = found;
    }

    // The glowing object fades in and out, unless the player is already looking at it.
    if (this.glowing && this.glowing !== this.current) {
      const pulse = 0.12 + 0.22 * Math.abs(Math.sin(performance.now() / 450));
      for (const mesh of this.glowing.object.meshes) {
        mesh.renderOverlay = true;
        mesh.overlayColor = HIGHLIGHT_COLOR;
        mesh.overlayAlpha = pulse;
      }
    }

    this.onTargetChange(found ? this.describe(found) : null);
  }

  private setHighlight(interactable: Interactable | null, on: boolean): void {
    for (const mesh of interactable?.object.meshes ?? []) {
      mesh.renderOverlay = on;
      mesh.overlayColor = HIGHLIGHT_COLOR;
      mesh.overlayAlpha = HIGHLIGHT_STRENGTH;
    }
  }

  /** Works out where on screen the prompt should go: beside the object's centre. */
  private describe(interactable: Interactable): InteractTarget {
    const engine = this.scene.getEngine();
    const canvas = engine.getRenderingCanvas();
    const width = canvas?.clientWidth ?? engine.getRenderWidth();
    const height = canvas?.clientHeight ?? engine.getRenderHeight();

    const centre = interactable.hitBox.getAbsolutePosition();
    const onScreen = Vector3.Project(
      centre,
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.camera.viewport.toGlobal(width, height),
    );
    return {
      id: interactable.object.id,
      prompt: interactable.prompt,
      screenX: onScreen.x,
      screenY: onScreen.y,
    };
  }
}
