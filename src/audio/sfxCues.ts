/**
 * sfxCues.ts — decides WHEN each sound effect plays (CLAUDE.md Section 10).
 *
 *   ping          a new objective arrives on the laptop or the phone (scenarios 1 and 2)
 *   phone_ring    the phone rings: from when scenario 3 becomes the objective until the
 *                 call is answered, and again if the player declines and it rings back
 *   door_beep     the badge is tapped at the server-room door (scenario 5), and the
 *                 exit door unlocks at the end
 *   ransomware    the ransomware screen (scenario 4's consequence)
 *   success       a safe outcome          breach   an unsafe outcome
 *   office_ambience  a quiet office loop while the player is in the office
 *   alarm         is played by the intro itself, when the lockdown begins
 *
 * Like the 3D hooks, this file only REACTS to what the game and the scenario
 * runner announce. It never changes the game.
 */
import type { Game } from "../core/Game";
import type { ScenarioEvent } from "../scenarios/types";
import type { AudioManager, SfxName } from "./AudioManager";

/** Sound played when each scenario becomes the objective. */
const OBJECTIVE_SOUNDS: Partial<Record<string, { name: SfxName; loop?: boolean }>> = {
  phishing: { name: "ping" },
  smishing: { name: "ping" },
  vishing: { name: "phone_ring", loop: true },
};

/** Nodes of the call scenario during which the phone is ringing. */
const RINGING_NODES = new Set(["incoming", "incomingAgain"]);

/** States in which the player is in the office (the ambience loop plays). */
const OFFICE_STATES = new Set(["INTRO", "TUTORIAL", "LOCKDOWN", "EXIT_SEQUENCE"]);

/**
 * Connects the game's events to sound effects.
 * @returns a handler for the scenario runner's events (pass it to RunnerUi.notify).
 */
export function connectSfxCues(game: Game, audio: AudioManager): (event: ScenarioEvent) => void {
  // ------------------------------------------------------------ game events
  game.events.on("stateChanged", ({ to }) => {
    if (OFFICE_STATES.has(to)) {
      audio.playSfx("office_ambience", { loop: true });
    } else {
      audio.stopLoops(); // menu screens have no background sound
    }
    if (to !== "LOCKDOWN") {
      audio.stopSfx("phone_ring");
    }
    if (to === "EXIT_SEQUENCE") {
      audio.playSfx("door_beep"); // the exit door unlocks
    }
  });

  game.events.on("phaseChanged", ({ phase }) => {
    if (game.state !== "LOCKDOWN") {
      return;
    }
    if (phase === "EXPLORE") {
      // A new objective: the laptop pings, the phone buzzes or starts ringing.
      const sound = OBJECTIVE_SOUNDS[game.currentScenario.id];
      if (sound) {
        audio.playSfx(sound.name, { loop: sound.loop });
      }
    }
  });

  game.events.on("outcome", (result) => {
    if (result.breach) {
      audio.playSfx("breach");
    } else if (result.outcome === "safe") {
      audio.playSfx("success");
    }
  });

  // ------------------------------------------------------- scenario events
  return (event) => {
    switch (event.type) {
      case "node":
        if (event.scenarioId === "vishing") {
          // The phone rings only while a call is incoming.
          if (RINGING_NODES.has(event.nodeId)) {
            audio.playSfx("phone_ring", { loop: true });
          } else {
            audio.stopSfx("phone_ring");
          }
        } else if (event.scenarioId === "tailgating" && event.nodeId === "arrive") {
          audio.playSfx("door_beep"); // the badge reader accepts the player's card
        }
        break;
      case "consequence":
        if (event.consequenceId === "ransomware") {
          audio.playSfx("ransomware");
        }
        break;
      case "finished":
      case "aborted":
        audio.stopSfx("phone_ring");
        break;
    }
  };
}
