/**
 * PlayerController.ts — first-person movement.
 *
 *  - WASD moves, the mouse looks around (after clicking the game to lock the pointer).
 *  - The player is an invisible capsule-shaped "body". Each frame we ask Babylon.js
 *    to move the body and it stops at anything marked `checkCollisions` (walls, desks).
 *  - The camera simply sits at eye height on top of the body.
 *
 * The office floor is flat, so the player's height never changes and no gravity is needed.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
// Side-effect import: adds the collision system used by moveWithCollisions().
import "@babylonjs/core/Collisions/collisionCoordinator";

/** Tunable numbers for the player. Distances in metres, speeds in metres per second. */
export interface PlayerSettings {
  eyeHeight: number;
  walkSpeed: number;
  /** Radius of the body: how close the player can get to a wall. */
  bodyRadius: number;
  /** Radians of turn per pixel of mouse movement. */
  mouseSensitivity: number;
}

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  eyeHeight: 1.6,
  walkSpeed: 2.4,
  bodyRadius: 0.28,
  mouseSensitivity: 0.0022,
};

/** How far up or down the player can look (just under 90 degrees). */
const MAX_PITCH = Math.PI / 2 - 0.05;

/** A long pause (e.g. the tab was in the background) must not teleport the player. */
const MAX_FRAME_SECONDS = 0.1;

export class PlayerController {
  readonly camera: FreeCamera;
  /** Set to false to stop the player moving and looking (used by overlays later). */
  enabled = true;
  /** Mouse-look speed from the Settings menu. 1 is the default. */
  sensitivityMultiplier = 1;

  private readonly body: Mesh;
  private readonly keysDown = new Set<string>();
  /** Left/right angle in radians. 0 looks north (+z). */
  private yaw = 0;
  /** Up/down angle in radians. Positive looks down. */
  private pitch = 0;
  /** A smooth turn in progress (see turnTowards), or null. */
  private turn: {
    fromYaw: number;
    toYaw: number;
    fromPitch: number;
    toPitch: number;
    elapsed: number;
    duration: number;
  } | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    private readonly settings: PlayerSettings = DEFAULT_PLAYER_SETTINGS,
  ) {
    this.camera = new FreeCamera("playerCamera", new Vector3(0, settings.eyeHeight, 0), scene);
    this.camera.minZ = 0.05; // lets the player get close to objects without seeing through them
    this.camera.maxZ = 60;
    this.camera.fov = 1.1; // about 63 degrees vertically

    // The invisible body. Its "ellipsoid" is the shape used for collisions.
    this.body = CreateBox("playerBody", { size: 0.1 }, scene);
    this.body.isVisible = false;
    this.body.isPickable = false;
    this.body.ellipsoid = new Vector3(
      settings.bodyRadius,
      settings.eyeHeight / 2,
      settings.bodyRadius,
    );
    this.body.position.y = settings.eyeHeight / 2;

    scene.collisionsEnabled = true;
    this.listenForInput();
    scene.onBeforeRenderObservable.add(() => this.update());
  }

  /** True while the browser has captured the mouse for looking around. */
  get isPointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /**
   * Asks the browser to capture the mouse. Browsers only allow this right after
   * a click, and refuse for about a second after the player pressed Esc; a
   * refusal is harmless because the "Click to look around" hint stays visible.
   */
  lockPointer(): void {
    if (this.isPointerLocked) {
      return;
    }
    try {
      // Newer browsers return a promise; older ones return nothing.
      const request = this.canvas.requestPointerLock() as Promise<void> | undefined;
      request?.catch(() => {});
    } catch {
      // Ignored for the reason above.
    }
  }

  /**
   * Turns the player's head smoothly to look at a point, without moving them.
   * Used when something happens beside the player while a dialogue panel has
   * the mouse, e.g. the courier walking up to the server-room door.
   */
  turnTowards(target: Vector3, seconds = 0.8): void {
    const eye = this.camera.position;
    const direction = target.subtract(eye);
    const toYaw = Math.atan2(direction.x, direction.z);
    // Turn the short way round: keep the change between -180 and +180 degrees.
    let change = toYaw - this.yaw;
    change = Math.atan2(Math.sin(change), Math.cos(change));
    this.turn = {
      fromYaw: this.yaw,
      toYaw: this.yaw + change,
      fromPitch: this.pitch,
      toPitch: -Math.atan2(direction.y, Math.hypot(direction.x, direction.z)),
      elapsed: 0,
      duration: Math.max(seconds, 0.01),
    };
  }

  /** Puts the player somewhere, looking at a point. */
  teleport(position: Vector3, lookAt: Vector3): void {
    this.turn = null;
    this.body.position.set(position.x, this.settings.eyeHeight / 2, position.z);
    const direction = lookAt.subtract(new Vector3(position.x, this.settings.eyeHeight, position.z));
    this.yaw = Math.atan2(direction.x, direction.z);
    this.pitch = -Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
    this.syncCamera();
  }

  private listenForInput(): void {
    // Clicking the game captures the mouse. The browser releases it again on Esc.
    this.canvas.addEventListener("click", () => {
      if (this.enabled) {
        this.lockPointer();
      }
    });

    document.addEventListener("mousemove", (event) => {
      if (!this.enabled || !this.isPointerLocked) {
        return;
      }
      const sensitivity = this.settings.mouseSensitivity * this.sensitivityMultiplier;
      this.yaw += event.movementX * sensitivity;
      this.pitch += event.movementY * sensitivity;
      this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.pitch));
    });

    // event.code is the physical key, so WASD works on any keyboard layout.
    window.addEventListener("keydown", (event) => this.keysDown.add(event.code));
    window.addEventListener("keyup", (event) => this.keysDown.delete(event.code));
    // If the window loses focus we never see the "key up", so forget all keys.
    window.addEventListener("blur", () => this.keysDown.clear());
  }

  /** Runs once per frame: move the body, then put the camera on top of it. */
  private update(): void {
    if (this.turn) {
      // Ease in and out, so the turn starts and stops gently.
      const turn = this.turn;
      // Real time, not capped like walking, so a slow computer finishes the turn on time.
      turn.elapsed += this.scene.getEngine().getDeltaTime() / 1000;
      const t = Math.min(turn.elapsed / turn.duration, 1);
      const eased = t * t * (3 - 2 * t);
      this.yaw = turn.fromYaw + (turn.toYaw - turn.fromYaw) * eased;
      this.pitch = turn.fromPitch + (turn.toPitch - turn.fromPitch) * eased;
      if (t >= 1) {
        this.turn = null;
      }
    }
    if (this.enabled) {
      const seconds = Math.min(this.scene.getEngine().getDeltaTime() / 1000, MAX_FRAME_SECONDS);

      // Work out the wanted direction from the keys: +1 forward / right, -1 back / left.
      const forward = (this.keysDown.has("KeyW") ? 1 : 0) - (this.keysDown.has("KeyS") ? 1 : 0);
      const right = (this.keysDown.has("KeyD") ? 1 : 0) - (this.keysDown.has("KeyA") ? 1 : 0);

      if (forward !== 0 || right !== 0) {
        // Turn "forward/right" into world x/z using the direction the player faces.
        const move = new Vector3(
          Math.sin(this.yaw) * forward + Math.cos(this.yaw) * right,
          0,
          Math.cos(this.yaw) * forward - Math.sin(this.yaw) * right,
        );
        move.normalize().scaleInPlace(this.settings.walkSpeed * seconds);
        this.body.moveWithCollisions(move);
        // Stay on the floor even if a collision nudged the body up or down.
        this.body.position.y = this.settings.eyeHeight / 2;
      }
    }
    this.syncCamera();
  }

  private syncCamera(): void {
    this.camera.position.set(this.body.position.x, this.settings.eyeHeight, this.body.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
