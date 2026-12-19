/**
 * sequences.ts — the two short non-interactive scenes (CLAUDE.md Section 8.1 and 8.8):
 *
 *   INTRO          4:55 pm: the player sits at the desk. Aina says AIN_01–03 and
 *                  walks out. 5:00 pm: the lights fade to red and the PA announces
 *                  the lockdown. About 30 seconds, with a Skip button.
 *   EXIT_SEQUENCE  the lights return to normal, the view walks to the exit door
 *                  and the screen fades out.
 *
 * Both use their own camera, so the player's position is not disturbed, and
 * both can be cut short at any moment (Skip, or the game moving on).
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import { estimateSeconds, splitSubtitle } from "../audio/subtitles";
import type { SubtitleDisplay } from "../audio/VoicePlayer";
import text from "../data/text.json";
import { el } from "../ui/dom";
import type { World } from "../world/createWorld";
import type { VoicePlayer, WaitFn } from "./types";

export interface SequencesOptions {
  world: World;
  uiRoot: HTMLElement;
  voice: VoicePlayer;
  subtitles: SubtitleDisplay;
  wait: WaitFn;
  /** Plays the short chime that comes before every PA announcement. */
  chime: () => void;
  /** Plays the lockdown alarm when the lights turn red. */
  alarm: () => void;
}

export interface Sequences {
  /** Plays the intro. `onDone` is called once, when it finishes or is skipped. */
  playIntro(onDone: () => void): void;
  /** Plays the exit. `onDone` is called once at the end. */
  playExit(onDone: () => void): void;
  /** Stops whatever is playing without calling its `onDone` (the game moved on). */
  cancel(): void;
  /** Red emergency lighting and the spinning alarm light, on or off. */
  setLockdownLook(lockdown: boolean, seconds?: number): void;
}

// ---- Intro staging (room coordinates, see assets.json) ----
/** The player's eyes when seated at the desk. */
const SEAT_VIEW = new Vector3(-1.05, 1.25, 0.5);
/** Where Aina stands while talking: in the corridor beside the player's cubicle. */
const AINA_SPOT: [number, number] = [0.05, 1.5];
/** Aina's way out: down the corridor between the desk pods to the exit door. */
const AINA_EXIT: [number, number][] = [
  [0, -1.0],
  [0, -3.5],
];
const AINA_WALK_MS = 4200;

// ---- Exit staging ----
const DOOR_VIEW = new Vector3(0, 1.6, -3.15);
const DOOR_TARGET = new Vector3(0, 1.45, -4);
const EXIT_WALK_MS = 4500;
const EXIT_FADE_MS = 1600;

export function createSequences(options: SequencesOptions): Sequences {
  const { world, voice, subtitles, wait } = options;
  const scene = world.scene;
  const aina = world.npcs.get("npcAina");
  const alarmLight = world.objects.get("lockdownLight");
  const exitDoor = world.objects.get("exitDoor");

  const camera = new FreeCamera("sequenceCamera", SEAT_VIEW.clone(), scene);
  camera.minZ = 0.05;
  camera.fov = 1.0;

  // ----------------------------------------------------------------- page parts
  const layer = el("div", "sequence-layer");
  layer.hidden = true;
  const timeCard = el("div", "sequence-time");
  const skip = el("button", "menu-button sequence-skip", text.intro.skip);
  skip.type = "button";
  const fade = el("div", "sequence-fade");
  layer.append(timeCard, skip, fade);
  options.uiRoot.append(layer);

  /** Increased whenever a sequence starts or stops, so an old one knows to stop. */
  let current = 0;
  let onSkip: () => void = () => {};
  skip.addEventListener("click", () => onSkip());

  function setLockdownLook(lockdown: boolean, seconds = 1.5): void {
    world.lights.setLockdown(lockdown, seconds);
    for (const animation of alarmLight?.animationGroups ?? []) {
      if (lockdown) {
        animation.start(true);
      } else {
        animation.stop();
      }
    }
  }

  /** A PA announcement: a chime, then the words as subtitle cards (it has no voice recording). */
  async function announce(speaker: string, words: string, stale: () => boolean): Promise<void> {
    options.chime();
    for (const card of splitSubtitle(words)) {
      subtitles.show(speaker, card);
      await wait(estimateSeconds(card) * 1000);
      if (stale()) return;
    }
    subtitles.hide();
  }

  /** Back to the player's own view, with every page part of the sequences hidden. */
  function cleanUp(): void {
    voice.stop();
    subtitles.hide();
    scene.activeCamera = world.player.camera;
    layer.hidden = true;
    fade.style.opacity = "0";
    aina?.stopWalking();
    aina?.setVisible(false);
    for (const mesh of exitDoor?.meshes ?? []) {
      mesh.renderOverlay = false;
    }
  }

  // ----------------------------------------------------------------------- intro
  function playIntro(onDone: () => void): void {
    const mine = ++current;
    const stale = (): boolean => mine !== current;
    let finished = false;
    let alarmPlayed = false;
    const soundAlarm = (): void => {
      if (!alarmPlayed) {
        alarmPlayed = true;
        options.alarm();
      }
    };

    /** Ends the intro in the same state whether it played through or was skipped. */
    const finish = (): void => {
      if (finished || stale()) return;
      finished = true;
      current += 1;
      cleanUp();
      setLockdownLook(true, 0);
      soundAlarm(); // a skipped intro still begins the lockdown with the alarm
      onDone();
    };
    onSkip = finish;

    setLockdownLook(false, 0);
    layer.hidden = false;
    skip.hidden = false;
    timeCard.textContent = text.intro.time1;
    camera.position.copyFrom(SEAT_VIEW);
    camera.setTarget(new Vector3(AINA_SPOT[0], 1.3, AINA_SPOT[1]));
    scene.activeCamera = camera;
    if (aina) {
      aina.setVisible(true);
      aina.placeAt(AINA_SPOT[0], AINA_SPOT[1], 0);
      aina.faceTowards(SEAT_VIEW.x, SEAT_VIEW.z);
      aina.play("talk");
    }

    void (async () => {
      // 4:55 pm — Aina's three lines.
      for (const voiceId of ["AIN_01", "AIN_02", "AIN_03"]) {
        await voice.play(voiceId);
        if (stale()) return;
      }
      // She walks out.
      void aina?.walkTo(AINA_EXIT, 1.5).then(() => {
        if (!stale()) aina.setVisible(false);
      });
      await wait(AINA_WALK_MS);
      if (stale()) return;

      // 5:00 pm — lockdown.
      timeCard.textContent = text.intro.time2;
      setLockdownLook(true, 2);
      soundAlarm();
      await announce(text.pa.speaker, text.pa.lockdown, stale);
      if (stale()) return;
      finish();
    })();
  }

  // ------------------------------------------------------------------------ exit
  function playExit(onDone: () => void): void {
    const mine = ++current;
    const stale = (): boolean => mine !== current;

    setLockdownLook(false, 2);
    layer.hidden = false;
    skip.hidden = true;
    timeCard.textContent = "";
    fade.style.opacity = "0";

    // Start from where the player is looking, then glide to the exit door.
    const from = world.player.camera.position.clone();
    camera.position.copyFrom(from);
    camera.setTarget(DOOR_TARGET);
    scene.activeCamera = camera;

    // The door brightens as it "opens" (the door model itself has no moving parts).
    for (const mesh of exitDoor?.meshes ?? []) {
      mesh.renderOverlay = true;
      mesh.overlayColor = Color3.White();
      mesh.overlayAlpha = 0;
    }

    const startedAt = performance.now();
    const observer = scene.onBeforeRenderObservable.add(() => {
      if (stale()) {
        scene.onBeforeRenderObservable.remove(observer);
        return;
      }
      const elapsed = performance.now() - startedAt;
      // "Ease in and out": start and stop gently instead of at constant speed.
      const t = Math.min(1, elapsed / EXIT_WALK_MS);
      const eased = t * t * (3 - 2 * t);
      Vector3.LerpToRef(from, DOOR_VIEW, eased, camera.position);
      camera.setTarget(DOOR_TARGET);
      for (const mesh of exitDoor?.meshes ?? []) {
        mesh.overlayAlpha = 0.85 * eased;
      }
      // Fade the whole screen to white over the last part of the walk.
      const fadeStart = EXIT_WALK_MS - EXIT_FADE_MS;
      fade.style.opacity = String(Math.min(1, Math.max(0, (elapsed - fadeStart) / EXIT_FADE_MS)));

      if (elapsed >= EXIT_WALK_MS + 400) {
        scene.onBeforeRenderObservable.remove(observer);
        current += 1;
        onDone(); // the ENDING screen now covers the view
        cleanUp();
      }
    });
  }

  return {
    playIntro,
    playExit,
    setLockdownLook,
    cancel(): void {
      current += 1;
      cleanUp();
    },
  };
}
