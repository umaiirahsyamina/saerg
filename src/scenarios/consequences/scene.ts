/**
 * scene.ts — what every consequence scene looks like, plus small helpers they share.
 *
 * A "scene" draws the beats of one scenario's consequence. The player
 * (src/ui/consequence.ts) runs the beats in order, shows each caption, and
 * gives the scene a `SceneContext` to draw with:
 *
 *   stage         a box inside the panel for 2D drawing (HTML elements)
 *   screen        a layer over the whole 3D view, for labels during camera cuts
 *   animate/wait  timing that runs on GAME time, so the pause menu freezes it
 *   worldView     turn on to see the 3D office through the panel (camera cuts)
 *   reducedMotion true when the player's system asks for less motion: scenes then
 *                 fade things in instead of shaking or sliding them
 *
 * All motion is driven frame by frame through `animate`, never by CSS
 * animations, because CSS keeps running while the game is paused.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

import type { Npc } from "../../world/Npc";
import type { BeatDef } from "./beats";

export interface SceneContext {
  stage: HTMLElement;
  /** A full-screen layer over the 3D view, for labels drawn on a camera cut (CCTV time, keys). */
  screen: HTMLElement;
  /** Calls `onFrame(progress)` from 0 to 1 over `ms` of game time. */
  animate(ms: number, onFrame: (progress: number) => void): Promise<void>;
  wait(ms: number): Promise<void>;
  reducedMotion: boolean;
  /** true = the 3D world shows through; the panel shrinks to a caption bar. */
  setWorldView(on: boolean): void;
}

export interface ConsequenceScene {
  /** Draws one beat. The player waits at least `beat.ms` whatever this does. */
  play(beat: BeatDef, ctx: SceneContext): Promise<void> | void;
  /** Puts the 3D world back as it was (camera, NPCs, colours). Called once, also on Skip. */
  finish(): void;
}

/** Makes a new scene each time a consequence plays, so no state is left over. */
export type SceneFactory = () => ConsequenceScene;

// ---------- Small helpers ----------

/** Splits a "a|b|c" value from scenarios.json into its parts. */
export function parts(value: string | undefined): string[] {
  return value ? value.split("|").map((part) => part.trim()) : [];
}

/** Formats a number of ringgit like the rest of the game: 1400 → "RM1,400". */
export function ringgit(amount: number): string {
  return `RM${Math.round(amount).toLocaleString("en-MY")}`;
}

/** Linear blend between two numbers. */
export function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Eases a 0–1 progress so movements start and stop gently. */
export function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Fades an element in over `ms` (also used in reduced motion, where it replaces sliding). */
export function fadeIn(ctx: SceneContext, element: HTMLElement, ms: number): Promise<void> {
  return ctx.animate(ms, (t) => {
    element.style.opacity = String(t);
  });
}

/**
 * Switches the view to a fixed camera and back. One per scene, so `restore()`
 * always returns to the player's own camera.
 */
export class CameraCut {
  private camera: FreeCamera | null = null;
  /** The camera to go back to (the player's own), remembered at the first cut. */
  private previous: Scene["activeCamera"] = null;
  private readonly scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** Looks from `position` at `target`. */
  show(position: Vector3, target: Vector3, fov = 0.9): FreeCamera {
    if (!this.camera) {
      this.previous = this.scene.activeCamera;
      this.camera = new FreeCamera("consequenceCamera", position.clone(), this.scene);
      this.camera.minZ = 0.05;
    }
    this.camera.position.copyFrom(position);
    this.camera.setTarget(target);
    this.camera.fov = fov;
    this.scene.activeCamera = this.camera;
    return this.camera;
  }

  restore(): void {
    if (!this.camera) {
      return;
    }
    this.scene.activeCamera = this.previous;
    this.camera.dispose();
    this.camera = null;
  }
}

/** Total length of a path of floor points [x, z]. */
function pathLength(points: [number, number][]): number {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return length;
}

/**
 * The point a fraction `t` of the way along a path, and the direction of
 * travel there (radians, 0 = north), for turning the character.
 */
export function pointAlong(
  points: [number, number][],
  t: number,
): { x: number; z: number; heading: number } {
  const total = pathLength(points);
  let remaining = total * Math.min(1, Math.max(0, t));
  for (let i = 1; i < points.length; i += 1) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const length = Math.hypot(bx - ax, bz - az);
    if (remaining <= length || i === points.length - 1) {
      const f = length === 0 ? 1 : Math.min(1, remaining / length);
      return { x: mix(ax, bx, f), z: mix(az, bz, f), heading: Math.atan2(bx - ax, bz - az) };
    }
    remaining -= length;
  }
  const [x, z] = points[points.length - 1];
  return { x, z, heading: 0 };
}

/**
 * Walks an NPC along a path in exactly `ms` of game time. Unlike Npc.walkTo,
 * which uses real time, this stops while the game is paused.
 * `onStep` runs every frame (used to move things he is carrying).
 */
export async function walkAlong(
  ctx: SceneContext,
  npc: Npc,
  points: [number, number][],
  ms: number,
  onStep?: (x: number, z: number, heading: number) => void,
): Promise<void> {
  npc.stopWalking(); // cancels any walk a hook started
  npc.setVisible(true);
  npc.play("walk");
  await ctx.animate(ms, (t) => {
    const { x, z, heading } = pointAlong(points, t);
    npc.root.position.set(x, 0, z);
    npc.root.rotation.y = heading;
    onStep?.(x, z, heading);
  });
  npc.play("idle");
}

/** A shortcut for the Vector3 constructor, to keep the camera tables short. */
export const v3 = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
