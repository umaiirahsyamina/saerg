/**
 * consequences/baiting.ts — Scenario 4, ransomware from the found USB drive.
 *
 *   fileOpens        the file name, with ".exe" boxed in red: it is a program
 *   filesLock        the player's files turn into padlocks one by one
 *   monitorsTurnRed  3D: a camera over the office, the monitors on the desks turn
 *                    red one by one as the ransomware spreads
 *   ransomNote       the ransom note with a countdown
 *
 * If the office has no monitors (a missing model), the 3D beat draws a row of
 * screens in the panel instead.
 */
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Node } from "@babylonjs/core/node";

import { el } from "../../ui/dom";
import type { World } from "../../world/createWorld";
import type { BeatDef } from "./beats";
import { CameraCut, fadeIn, parts, v3, type ConsequenceScene, type SceneContext } from "./scene";

/** High over the exit door, looking across both desk pods. */
const OVERVIEW_FROM = v3(0, 2.75, -3.4);
const OVERVIEW_AT = v3(0, 0.9, 0.6);
/** The desks whose monitors turn red. */
const DESK_IDS = ["playerDesk", "deskWestPodSouth", "deskEastPodNorth", "deskEastPodSouth"];
const RANSOM_RED = Color3.FromHexString("#F0645A");
/** Screens drawn in the panel when no monitors were found in the 3D office. */
const FALLBACK_SCREENS = 8;

/** True if a mesh, or one of the nodes above it, is called "Monitor…". */
function isMonitor(mesh: AbstractMesh): boolean {
  for (let node: Node | null = mesh; node; node = node.parent) {
    if (/monitor/i.test(node.name)) {
      return true;
    }
  }
  return false;
}

/** The monitors on the office desks, grouped per screen (by parent), nearest first. */
function findMonitors(world: World): AbstractMesh[][] {
  const groups = new Map<unknown, AbstractMesh[]>();
  for (const id of DESK_IDS) {
    for (const mesh of world.objects.get(id)?.meshes ?? []) {
      if (isMonitor(mesh)) {
        const key = mesh.parent ?? mesh;
        groups.set(key, [...(groups.get(key) ?? []), mesh]);
      }
    }
  }
  const distance = (group: AbstractMesh[]): number =>
    group[0].getAbsolutePosition().subtract(OVERVIEW_FROM).length();
  return [...groups.values()].sort((a, b) => distance(a) - distance(b));
}

export function createBaitingScene(world: World | null): ConsequenceScene {
  const cut = world ? new CameraCut(world.scene) : null;
  /** The overlay settings of every mesh we tinted, so `finish` can put them back. */
  const tinted = new Map<AbstractMesh, [boolean, Color3, number]>();

  function tint(group: AbstractMesh[], amount: number): void {
    for (const mesh of group) {
      if (!tinted.has(mesh)) {
        tinted.set(mesh, [mesh.renderOverlay, mesh.overlayColor.clone(), mesh.overlayAlpha]);
      }
      mesh.renderOverlay = true;
      mesh.overlayColor = RANSOM_RED;
      mesh.overlayAlpha = 0.85 * amount;
    }
  }

  function fileOpens(beat: BeatDef, ctx: SceneContext): Promise<void> {
    // "Bonus_2026.xlsx|.exe": the name as it looks, and the part that gives it away.
    const [name, extension] = parts(beat.value);
    const file = el("p", "cq-filename cq-mono");
    const giveaway = el("span", "cq-giveaway", extension ?? "");
    file.append(el("span", "", name ?? ""), giveaway);
    const bar = el("div", "cq-progress");
    const fill = el("div", "cq-progress-fill");
    bar.append(fill);
    ctx.stage.append(file, bar);

    return ctx.animate(beat.ms * 0.9, (t) => {
      giveaway.classList.toggle("is-marked", t > 0.25);
      fill.style.width = `${Math.round(t * 100)}%`;
    });
  }

  function filesLock(beat: BeatDef, ctx: SceneContext): Promise<void> {
    const grid = el("div", "cq-files");
    const tiles = parts(beat.value).map((name) => {
      const tile = el("div", "cq-file");
      const label = el("span", "cq-file-name cq-mono", name);
      tile.append(el("span", "cq-file-icon"), label);
      grid.append(tile);
      return { tile, label, name };
    });
    ctx.stage.append(grid);

    return ctx.animate(beat.ms * 0.9, (t) => {
      const locked = Math.floor(t * tiles.length + 0.001);
      tiles.forEach(({ tile, label, name }, index) => {
        const isLocked = index < locked;
        tile.classList.toggle("is-locked", isLocked);
        label.textContent = isLocked ? `${name}.locked` : name;
      });
    });
  }

  async function monitorsTurnRed(beat: BeatDef, ctx: SceneContext): Promise<void> {
    const monitors = world ? findMonitors(world) : [];
    if (!cut || monitors.length === 0) {
      // Placeholder: a row of screens in the panel.
      console.warn("[consequence] No office monitors found; drawing placeholder screens");
      const row = el("div", "cq-screens");
      const screens = Array.from({ length: FALLBACK_SCREENS }, () => {
        const screen = el("span", "cq-screen");
        row.append(screen);
        return screen;
      });
      ctx.stage.append(row);
      return ctx.animate(beat.ms * 0.9, (t) => {
        screens.forEach((screen, i) => screen.classList.toggle("is-red", i < t * screens.length));
      });
    }

    ctx.setWorldView(true);
    cut.show(OVERVIEW_FROM, OVERVIEW_AT, 1.0);
    // Each monitor fades to red in turn; with reduced motion they fade together, slowly.
    return ctx.animate(beat.ms * 0.9, (t) => {
      monitors.forEach((group, index) => {
        const start = ctx.reducedMotion ? 0 : index / monitors.length;
        const span = ctx.reducedMotion ? 1 : 1 / monitors.length;
        const amount = Math.min(1, Math.max(0, (t - start) / span));
        if (amount > 0) {
          tint(group, amount);
        }
      });
    });
  }

  function ransomNote(beat: BeatDef, ctx: SceneContext): Promise<void> {
    ctx.setWorldView(false);
    const note = el("div", "cq-alert is-ransom");
    const clock = el("p", "cq-countdown cq-mono", beat.value ?? "");
    note.append(el("p", "cq-alert-detail", beat.detail ?? ""), clock);
    ctx.stage.append(note);

    // "47:59:59" counts down once a second of game time.
    const [h, m, s] = (beat.value ?? "0:0:0").split(":").map(Number);
    const startSeconds = h * 3600 + m * 60 + s;
    const pad = (n: number): string => String(n).padStart(2, "0");
    void fadeIn(ctx, note, 400);
    return ctx.animate(beat.ms, (t) => {
      const left = startSeconds - Math.floor((t * beat.ms) / 1000);
      clock.textContent = `${pad(Math.floor(left / 3600))}:${pad(Math.floor(left / 60) % 60)}:${pad(left % 60)}`;
    });
  }

  const actions: Record<string, (beat: BeatDef, ctx: SceneContext) => Promise<void>> = {
    fileOpens,
    filesLock,
    monitorsTurnRed,
    ransomNote,
  };

  return {
    play: (beat, ctx) => actions[beat.action]?.(beat, ctx),
    finish() {
      cut?.restore();
      for (const [mesh, [render, color, alpha]] of tinted) {
        mesh.renderOverlay = render;
        mesh.overlayColor = color;
        mesh.overlayAlpha = alpha;
      }
      tinted.clear();
    },
  };
}
