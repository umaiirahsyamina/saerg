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
 * Objects can also be made to GLOW (pulse amber) to draw the eye: the next
 * objective, or the places a carried item can be taken to.
 *
 * This file only finds and reports interactions. What an interaction DOES is
 * decided by whoever listens to `onInteract`.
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
  /** The prompt from assets.json. */
  defaultPrompt: string;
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
  private readonly byId = new Map<string, Interactable>();
  private current: Interactable | null = null;
  /** Objects that pulse to draw attention. */
  private glowing = new Set<Interactable>();
  /** Temporary prompts, e.g. "Plug the USB drive into your computer" on the computer. */
  private readonly promptOverrides = new Map<string, string>();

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
   * Makes objects pulse amber to draw the player's eye (a buzzing phone, a new
   * email, the places a carried item can go). Pass an empty list to stop.
   */
  setGlowing(objectIds: string[]): void {
    const next = new Set<Interactable>();
    for (const id of objectIds) {
      const interactable = this.byId.get(id);
      if (interactable) {
        next.add(interactable);
      }
    }
    for (const previous of this.glowing) {
      if (!next.has(previous) && previous !== this.current) {
        this.setHighlight(previous, false);
      }
    }
    this.glowing = next;
  }

  /** Replaces an object's prompt for a while. Pass null to restore the normal one. */
  setPrompt(objectId: string, prompt: string | null): void {
    if (prompt === null) {
      this.promptOverrides.delete(objectId);
    } else {
      this.promptOverrides.set(objectId, prompt);
    }
  }

  /** Lets an object be looked at and used, or not (e.g. an item while it is being carried). */
  setInteractive(objectId: string, interactive: boolean): void {
    const interactable = this.byId.get(objectId);
    if (interactable) {
      interactable.hitBox.isPickable = interactive;
    }
  }

  /** Creates the invisible hit box around an object and remembers it. */
  private register(object: PlacedObject): void {
    // A hidden object has no size until it is shown, so measure it while enabled.
    const wasEnabled = object.root.isEnabled();
    object.root.setEnabled(true);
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
    // Keep the hit box attached to the object so it follows (and hides with) the object.
    hitBox.setParent(object.root);
    object.root.setEnabled(wasEnabled);

    const interactable: Interactable = {
      object,
      defaultPrompt: object.def.interact?.prompt ?? object.id,
      hitBox,
    };
    this.byHitBox.set(hitBox, interactable);
    this.byId.set(object.id, interactable);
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

    // Glowing objects fade in and out, unless the player is already looking at them.
    if (this.glowing.size > 0) {
      const pulse = 0.12 + 0.22 * Math.abs(Math.sin(performance.now() / 450));
      for (const interactable of this.glowing) {
        if (interactable !== this.current) {
          this.tint(interactable, true, pulse);
        }
      }
    }

    this.onTargetChange(found ? this.describe(found) : null);
  }

  private setHighlight(interactable: Interactable | null, on: boolean): void {
    if (interactable) {
      this.tint(interactable, on, HIGHLIGHT_STRENGTH);
    }
  }

  private tint(interactable: Interactable, on: boolean, strength: number): void {
    for (const mesh of interactable.object.meshes) {
      mesh.renderOverlay = on;
      mesh.overlayColor = HIGHLIGHT_COLOR;
      mesh.overlayAlpha = strength;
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
    const id = interactable.object.id;
    return {
      id,
      prompt: this.promptOverrides.get(id) ?? interactable.defaultPrompt,
      screenX: onScreen.x,
      screenY: onScreen.y,
    };
  }
}
