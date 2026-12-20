/**
 * consequences/tailgating.ts — Scenario 5, the courier steals from the server room.
 *
 *   walksIn     3D: seen over the player's shoulder, the courier walks through the
 *               server-room door the player held open
 *   cctvReplay  3D: the view switches to a grainy black-and-white security camera
 *               with a running timestamp; the door stays shut while he is inside
 *   walksOut    3D: still on CCTV, he comes out carrying a laptop and a hard drive
 *               and walks off down the corridor
 *
 * Without the courier model the same beats are drawn in the panel as a
 * timestamped CCTV log, so the story still reads.
 */
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";

import { el } from "../../ui/dom";
import type { World } from "../../world/createWorld";
import { AWAY, BY_THE_DOOR, THROUGH_THE_DOOR } from "../hooks/tailgating";
import type { BeatDef } from "./beats";
import { CameraCut, parts, v3, walkAlong, type ConsequenceScene, type SceneContext } from "./scene";

/** Behind and beside the player at the badge reader, looking at the door. */
const SHOULDER_FROM = v3(1.8, 1.8, 1.9);
const SHOULDER_AT = v3(0, 1.2, 4);
/** A ceiling camera over the exit door, looking up the corridor to the server room. */
const CCTV_FROM = v3(0, 2.8, -3.6);
const CCTV_AT = v3(0, 1.3, 3.5);
/** Grey, harsh and slightly dark, like old security footage. */
const CCTV_FILTER = "grayscale(1) contrast(1.35) brightness(0.85)";
/** The part of AWAY he walks during the beat: up the corridor towards the camera. */
const WALK_OUT: [number, number][] = [THROUGH_THE_DOOR, ...AWAY.slice(0, 2)];

/** "17:14:02" plus some seconds, as "17:14:09". */
function addSeconds(time: string, seconds: number): string {
  const [h, m, s] = time.split(":").map(Number);
  const total = h * 3600 + m * 60 + s + Math.floor(seconds);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

export function createTailgatingScene(world: World | null): ConsequenceScene {
  const courier = world?.npcs.get("npcCourier") ?? null;
  const cut = world ? new CameraCut(world.scene) : null;
  const canvas = world?.scene.getEngine().getRenderingCanvas() ?? null;
  /** The laptop and hard drive he carries out (simple boxes, created when needed). */
  let loot: Mesh[] = [];

  /** The CCTV labels over the picture: camera name, timestamp and a REC light. */
  function drawCctv(beat: BeatDef, ctx: SceneContext, target: HTMLElement): (t: number) => void {
    const layer = el("div", "cq-cctv");
    const time = el("span", "cq-cctv-time", beat.value ?? "");
    // detail: "camera name|recording label", e.g. "CAM 03 · SERVER ROOM DOOR|REC".
    const [camera, recording] = parts(beat.detail);
    const rec = el("span", "cq-cctv-rec", recording ?? "");
    layer.append(el("span", "cq-cctv-camera", camera ?? ""), time, rec);
    target.append(layer);
    return (t) => {
      const seconds = (t * beat.ms) / 1000;
      time.textContent = addSeconds(beat.value ?? "00:00:00", seconds);
      // The REC dot blinks once a second (well under 3 flashes per second);
      // with reduced motion it stays on.
      rec.classList.toggle("is-off", !ctx.reducedMotion && seconds % 1 >= 0.5);
    };
  }

  function setCctvLook(on: boolean): void {
    if (canvas) {
      canvas.style.filter = on ? CCTV_FILTER : "";
    }
  }

  async function walksIn(beat: BeatDef, ctx: SceneContext): Promise<void> {
    if (!courier || !cut) {
      ctx.stage.append(el("p", "cq-log cq-mono", beat.caption));
      return;
    }
    ctx.setWorldView(true);
    cut.show(SHOULDER_FROM, SHOULDER_AT);
    await walkAlongIfPossible(ctx, [BY_THE_DOOR, THROUGH_THE_DOOR], beat.ms * 0.75);
    courier.setVisible(false); // he is through the door
  }

  async function cctvReplay(beat: BeatDef, ctx: SceneContext): Promise<void> {
    if (!courier || !cut) {
      const update = drawCctv(beat, ctx, ctx.stage);
      await ctx.animate(beat.ms, update);
      return;
    }
    ctx.setWorldView(true);
    setCctvLook(true);
    cut.show(CCTV_FROM, CCTV_AT, 0.75);
    courier.setVisible(false); // inside, out of sight
    await ctx.animate(beat.ms, drawCctv(beat, ctx, ctx.screen));
  }

  async function walksOut(beat: BeatDef, ctx: SceneContext): Promise<void> {
    if (!courier || !cut || !world) {
      const update = drawCctv(beat, ctx, ctx.stage);
      await ctx.animate(beat.ms, update);
      return;
    }
    ctx.setWorldView(true);
    setCctvLook(true);
    cut.show(CCTV_FROM, CCTV_AT, 0.75);
    const update = drawCctv(beat, ctx, ctx.screen);
    loot = makeLoot(world);
    await Promise.all([
      ctx.animate(beat.ms, update),
      walkAlongIfPossible(ctx, WALK_OUT, beat.ms, (x, z, heading) => {
        // Held in front of his chest, so it moves with him.
        loot.forEach((mesh, i) => {
          mesh.position.set(
            x + Math.sin(heading) * 0.38,
            1.18 + i * 0.05,
            z + Math.cos(heading) * 0.38,
          );
          mesh.rotation.y = heading;
        });
      }),
    ]);
  }

  /** Walks the courier along a path in game time (see walkAlong in scene.ts). */
  function walkAlongIfPossible(
    ctx: SceneContext,
    points: [number, number][],
    ms: number,
    onStep?: (x: number, z: number, heading: number) => void,
  ): Promise<void> {
    return courier ? walkAlong(ctx, courier, points, ms, onStep) : Promise.resolve();
  }

  const actions: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
    walksIn,
    cctvReplay,
    walksOut,
  };

  return {
    play: (beat, ctx) => actions[beat.action]?.(beat, ctx),
    finish() {
      setCctvLook(false);
      cut?.restore();
      loot.forEach((mesh) => mesh.dispose(false, true));
      loot = [];
      if (courier) {
        courier.stopWalking();
        courier.setVisible(false); // the hook puts him back if the player retries
      }
    },
  };
}

/** A laptop and a hard drive, as dark boxes (no extra models to download). */
function makeLoot(world: World): Mesh[] {
  const material = new StandardMaterial("consequenceLoot", world.scene);
  material.diffuseColor = Color3.FromHexString("#2C3640");
  const laptop = CreateBox("loot_laptop", { width: 0.34, height: 0.025, depth: 0.24 }, world.scene);
  const drive = CreateBox("loot_drive", { width: 0.12, height: 0.03, depth: 0.08 }, world.scene);
  for (const mesh of [laptop, drive]) {
    mesh.material = material;
    mesh.isPickable = false;
  }
  return [laptop, drive];
}
