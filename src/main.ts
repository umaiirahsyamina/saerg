/**
 * main.ts — entry point. Runs once when the page loads and connects the parts:
 *
 *   world (3D)  ←→  game (rules)  ←→  UI (screens, HUD, overlays, pause menu)
 *
 * 1. Start the Babylon.js engine (or show a friendly message if WebGL is missing).
 * 2. Show the loading screen and build the 3D world.
 * 3. Create the game logic, the scenario runner and the UI.
 * 4. Wire them together: input → game, game events → UI, game state → world.
 */
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

import "./styles/main.css";
import "./styles/hud.css";
import "./styles/menus.css";
import "./styles/screens.css";
import "./styles/scenarios.css";
import "./styles/finale.css";
import { AnalyticsClient } from "./analytics/AnalyticsClient";
import { LeaderboardClient } from "./analytics/LeaderboardClient";
import { connectAnalytics, downloadJson } from "./analytics/connectAnalytics";
import { AudioManager, type SfxName } from "./audio/AudioManager";
import { connectSfxCues } from "./audio/sfxCues";
import { createVoicePlayer, getVoiceLine, VOICE_IDS } from "./audio/VoicePlayer";
import { API_URL, DEBUG_FLAGS } from "./config";
import { currentDevice, isTouchOnlyDevice } from "./core/device";
import { Game } from "./core/Game";
import { RULES } from "./core/rules";
import type { DayInfo } from "./core/types";
import { IdleNudge } from "./core/IdleNudge";
import { Session } from "./core/Session";
import { Settings } from "./core/Settings";
import assetsJson from "./data/assets.json";
import scenariosJson from "./data/scenarios.json";
import text from "./data/text.json";
import { GameClock } from "./scenarios/GameClock";
import { createWorldHooks } from "./scenarios/hooks";
import { createConsequenceScenes } from "./scenarios/consequences";
import { createRunnerUi } from "./scenarios/runnerUi";
import { ScenarioRunner } from "./scenarios/ScenarioRunner";
import {
  createSequences,
  OFFICE_EXIT,
  PANTRY_EXIT,
  PANTRY_SEAT,
  PANTRY_SEAT_LOOK,
} from "./scenarios/sequences";
import { createTutorial } from "./scenarios/tutorial";
import type { ScenarioDef, WorldTarget } from "./scenarios/types";
import { createCrosshair } from "./ui/crosshair";
import { createConsequencePlayer } from "./ui/consequence";
import { createDebugPanel } from "./ui/debugPanel";
import { el, fill } from "./ui/dom";
import { showExitKeypad } from "./ui/exitKeypad";
import { createHud } from "./ui/hud";
import { showLoadingScreen } from "./ui/loadingScreen";
import { createPauseMenu } from "./ui/pauseMenu";
import { createScreenManager } from "./ui/screens";
import { createSubtitleBar } from "./ui/subtitleBar";
import { showUseLaptop, showWebGLError } from "./ui/webglError";
import { createAreaSwitch } from "./world/areas";
import { createWorld } from "./world/createWorld";
import { freezeStaticMaterials } from "./world/OfficeBuilder";
import { ResolutionGovernor } from "./world/ResolutionGovernor";
import { startTitleView } from "./world/titleView";

/** How long the next scenario's object pulses after it becomes the objective. */
const TARGET_GLOW_MS = 15000;

/** ?debug=1&fast=1 runs scenario timing (speech, typing, waits) this many times faster. */
const FAST_DEBUG_SCALE = 0.05;

/** Time between red flags appearing in a debrief. */
const DEBRIEF_REVEAL_MS = 1200;

/** How long the instruction for an in-office step ("You are carrying...") stays on screen. */
const INSTRUCTION_SECONDS = 10;

/**
 * A frame never counts for more than this. When the tab is hidden the browser stops
 * drawing; the first frame afterwards must not swallow minutes of lockdown time.
 */
const MAX_FRAME_SECONDS = 0.25;

/** How often the frame rate is checked to adjust the resolution. */
const GOVERNOR_INTERVAL_MS = 1000;

/** Ignore Esc for a moment after the menu opens, so one key press cannot open and close it. */
const ESCAPE_GUARD_MS = 300;

/** Where the player stands when the tutorial begins: in the aisle, looking towards the desk. */
const TUTORIAL_START = new Vector3(0, 0, -2.2);
const TUTORIAL_LOOK_AT = new Vector3(-1.66, 1.0, 0.48);

/** Looks up an element by id and stops with a clear error if index.html is missing it. */
function getRequiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`index.html is missing the #${id} element`);
  }
  return element as T;
}

async function start(): Promise<void> {
  const canvas = getRequiredElement<HTMLCanvasElement>("game-canvas");
  const uiRoot = getRequiredElement<HTMLDivElement>("ui-root");

  // Phones and tablets have no keyboard or mouse to play with (mobile is out of scope).
  // Stop here, before any model is downloaded. ?debug=1 skips the check for testing.
  if (isTouchOnlyDevice(currentDevice()) && !DEBUG_FLAGS.debug) {
    console.warn("[SAERG] No mouse or trackpad found: asking for a laptop or desktop.");
    showUseLaptop(uiRoot);
    return;
  }

  // Some browsers (or disabled graphics drivers) offer no WebGL at all (Section 8.9).
  const probe = document.createElement("canvas");
  if (!probe.getContext("webgl2") && !probe.getContext("webgl")) {
    console.error("[SAERG] WebGL is unavailable.");
    showWebGLError(uiRoot);
    return;
  }

  let engine: Engine;
  try {
    // "true" switches on antialiasing (smoother edges).
    // canvasTabIndex -1: Babylon.js would otherwise put the canvas first in the Tab order
    // (tabindex 1). The game listens for keys on the whole window, so the canvas never needs
    // keyboard focus; keep it out of the way of keyboard users (accessibility audit).
    engine = new Engine(canvas, true, { canvasTabIndex: -1 });
  } catch (error) {
    // The browser could not create a WebGL context (very old browser or disabled GPU).
    console.error("[SAERG] WebGL is unavailable:", error);
    showWebGLError(uiRoot);
    return;
  }
  window.addEventListener("resize", () => engine.resize());

  // ------------------------------------------------------------------ BOOT
  const loading = showLoadingScreen(uiRoot);
  const world = await createWorld(engine, canvas, (fraction) => loading.setProgress(fraction));
  await world.scene.whenReadyAsync();
  loading.hide();

  // ------------------------------------------------------------- performance
  freezeStaticMaterials(world.objects);
  // The game does its own "what is in front of me" check (Interactables), so
  // Babylon's check on every mouse movement and click is wasted work.
  world.scene.skipPointerMovePicking = true;
  world.scene.skipPointerDownPicking = true;
  world.scene.skipPointerUpPicking = true;
  const governor = new ResolutionGovernor();
  window.setInterval(() => {
    const level = governor.update(engine.getFps(), GOVERNOR_INTERVAL_MS / 1000);
    if (level !== null) {
      engine.setHardwareScalingLevel(level);
      console.info(`[SAERG] Frame rate low: 3D resolution scale now 1/${level}.`);
    }
  }, GOVERNOR_INTERVAL_MS);
  // NPCs appear only when their scene begins.
  world.npcs.forEach((npc) => npc.setVisible(false));

  // ------------------------------------------------------- game logic + UI
  const scenarioDefs = scenariosJson.scenarios as unknown as ScenarioDef[];
  const game = new Game(scenarioDefs, RULES, scenariosJson.days as DayInfo[]);
  /** Day 1 is played in the office, Day 2 in the pantry; only one is switched on at a time. */
  const areas = createAreaSwitch(world.objects);
  const session = new Session();
  const settings = new Settings(window.localStorage);
  /** Scenario timing runs on this clock, which stops while the game is paused. */
  const clock = new GameClock();

  // -------------------------------------------------------------- analytics
  // Research events go to the server every 5 s, and are kept on this computer
  // until the server confirms them (Section 11).
  const analytics = new AnalyticsClient({
    apiUrl: API_URL,
    storage: window.localStorage,
    fetch: (input, init) => window.fetch(input, init),
    sendBeacon: (url, data) => navigator.sendBeacon(url, data),
    isReplay: () => game.isReplay,
  });
  const { startSession: startAnalyticsSession } = connectAnalytics(game, session, analytics, {
    userAgent: navigator.userAgent,
  });
  analytics.start();
  // When the tab is closed, refreshed or hidden, hand the queue to the browser to deliver.
  window.addEventListener("pagehide", () => analytics.flushOnExit());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      analytics.flushOnExit();
    }
  });

  // The order here is the stacking order on screen: later ones sit on top.
  const hud = createHud(uiRoot);
  const crosshair = createCrosshair(uiRoot);
  const overlayRoot = el("div", "overlay-root"); // scenario overlays, debrief, keypad
  uiRoot.append(overlayRoot);
  const subtitles = createSubtitleBar(uiRoot, settings);

  // ------------------------------------------------------------------ sound
  const audioConfig = assetsJson.audio;
  const audio = new AudioManager(
    import.meta.env.BASE_URL,
    { voice: audioConfig.voicePath, sfx: audioConfig.sfxPath },
    audioConfig.sfx as Partial<Record<SfxName, string | null>>,
  );
  const voice = createVoicePlayer({ audio, subtitles, wait: clock.wait });
  // Download the 33 voice lines in the background while the participant reads the consent sheet.
  audio.preloadVoices(VOICE_IDS.map((id) => getVoiceLine(id)?.file ?? "").filter(Boolean));
  settings.subscribe((values) => audio.setVolumes(values.masterVolume, values.voiceVolume));
  // Browsers only allow sound after a click or key press. The consent button unlocks it;
  // this is a fallback for paths that skip consent (Play again, the debug panel).
  const unlockOnGesture = (): void => audio.unlock();
  window.addEventListener("pointerdown", unlockOnGesture);
  window.addEventListener("keydown", unlockOnGesture);
  const sfxCues = connectSfxCues(game, audio);

  /** A PA announcement: a chime, then the words as a subtitle (there is no recording). */
  function announce(words: string): void {
    audio.chime();
    hud.showPa(words);
  }

  const sequences = createSequences({
    world,
    uiRoot,
    voice,
    subtitles,
    wait: clock.wait,
    chime: () => audio.chime(),
    alarm: () => audio.playSfx("alarm"),
  });
  const screens = createScreenManager(uiRoot, {
    game,
    session,
    unlockAudio: () => audio.unlock(),
    playVoice: (voiceId) => void voice.play(voiceId),
    // The leaderboard on the THANKS screen. Scores come from the server's stored
    // game_end events; the browser only sends the nickname.
    leaderboard: new LeaderboardClient({
      apiUrl: API_URL,
      fetch: (input, init) => window.fetch(input, init),
      sessionId: () => session.sessionId,
      deliverEvents: () => analytics.flush(),
    }),
    researcher: DEBUG_FLAGS.researcher
      ? {
          unsentCount: () => analytics.unsent.length,
          download: () => {
            const code = session.participantCode || "no-consent";
            const date = new Date().toISOString().slice(0, 10);
            downloadJson(analytics.exportData(), `saerg-session-${code}-${date}.json`);
          },
        }
      : undefined,
  });
  const pauseMenu = createPauseMenu(uiRoot, settings);

  /** Normally Esc (which frees the mouse) opens the pause menu. The debug panel can switch that off. */
  let autoPause = true;
  let pauseOpenedAt = 0;
  let wasPointerLocked = false;
  /** True while a scenario panel (overlay, debrief, keypad, ...) is open over the 3D view. */
  let overlayOpen = false;
  /** True during the tutorial's tour of the HUD, when every part of the HUD must be visible. */
  let hudTour = false;
  /** Set just before WE release the mouse, so that release is not mistaken for Esc. */
  let expectingUnlock = false;

  /** INTRO, DAY_INTRO and EXIT_SEQUENCE are watched, not played: no walking, no pause menu. */
  const isCinematic = (): boolean =>
    game.state === "INTRO" || game.state === "DAY_INTRO" || game.state === "EXIT_SEQUENCE";

  /** Frees the mouse on purpose (a panel or screen needs it), without opening the pause menu. */
  function releasePointer(): void {
    if (world.player.isPointerLocked) {
      expectingUnlock = true;
      document.exitPointerLock();
    }
  }

  /** Makes the 3D world and the HUD match the game state. */
  function syncWorld(): void {
    const inOffice = game.isPlayable && !screens.isOpen;
    const walking = inOffice && !isCinematic() && !game.isPaused && !overlayOpen;
    world.player.enabled = walking;
    world.interactables.enabled = walking;
    hud.setVisible(inOffice && game.state !== "INTRO" && game.state !== "DAY_INTRO");
    hud.setCompact(overlayOpen && !hudTour);
    crosshair.setVisible(inOffice && !isCinematic() && !overlayOpen);
    crosshair.setPointerLocked(world.player.isPointerLocked || pauseMenu.isOpen);
    if (!walking) {
      releasePointer();
    }
  }

  /** Called by scenario panels when they open and close. */
  function setOverlayOpen(open: boolean): void {
    overlayOpen = open;
    updateIdleNudge();
    syncWorld();
    if (!open && game.isPlayable && !isCinematic() && !screens.isOpen && !pauseMenu.isOpen) {
      // Closing a panel is a click or key press, so the browser lets us take the mouse back.
      world.player.lockPointer();
    }
  }

  // ------------------------------------------------------------- scenarios
  /** Objects that currently choose a scenario option when the player presses E on them. */
  const worldTargets = new Map<string, WorldTarget>();

  function setWorldTargets(targets: WorldTarget[], instruction?: string): void {
    worldTargets.forEach((_target, objectId) => world.interactables.setPrompt(objectId, null));
    worldTargets.clear();
    for (const target of targets) {
      worldTargets.set(target.objectId, target);
      world.interactables.setPrompt(target.objectId, target.prompt);
    }
    world.interactables.setGlowing(targets.map((target) => target.objectId));
    if (instruction) {
      hud.showNotice(instruction, INSTRUCTION_SECONDS);
    }
  }

  const worldHooks = createWorldHooks(world);

  // Milestone 10: after an unsafe choice, a short animated scene shows what the
  // attacker does next. It runs on the game clock, so the pause menu freezes it.
  const showConsequence = createConsequencePlayer({
    parent: overlayRoot,
    scenes: createConsequenceScenes(world),
    wait: clock.wait,
    animate: clock.animate,
  });

  // All six scenarios are played from scenarios.json by the generic runner.
  const runner = new ScenarioRunner({
    game,
    scenarios: scenarioDefs,
    ui: createRunnerUi({
      overlayRoot,
      setOverlayOpen,
      setWorldTargets,
      // Scenario events go to the 3D hooks (NPCs, camera, USB drive) and to the sound cues.
      notify: (event) => {
        worldHooks(event);
        sfxCues(event);
      },
      showNotice: (message, seconds) => hud.showNotice(message, seconds),
      debriefRevealMs: () => Math.max(40, DEBRIEF_REVEAL_MS * clock.scale),
      showConsequence,
    }),
    voice,
    wait: clock.wait,
  });

  const tutorial = createTutorial({
    game,
    world,
    phishing: scenarioDefs[0],
    uiRoot,
    overlayRoot,
    setOverlayOpen,
    setHudTour: (running) => (hudTour = running),
  });

  // The code keypad, shown after the day's last scenario (phase EXIT_CODE):
  // Day 1 on the wall by the exit door, Day 2 on the pantry laptop after logging in.
  let closeKeypad: (() => void) | null = null;

  function hideKeypad(): void {
    if (closeKeypad) {
      closeKeypad();
      closeKeypad = null;
      setOverlayOpen(false);
    }
  }

  function openKeypad(): void {
    if (closeKeypad || game.state !== "LOCKDOWN" || game.phase !== "EXIT_CODE") {
      return;
    }
    world.interactables.setGlowing([]);
    closeKeypad = showExitKeypad(overlayRoot, {
      length: game.dayScenarios.length,
      // The laptop asks for a login first; the door keypad does not.
      login: game.day.exitObjectId === game.currentScenario.locationObjectId,
      submit: (code) => game.submitExitCode(code),
      onLeave: hideKeypad,
    });
    setOverlayOpen(true);
  }

  /** The object the player should use next: the scenario's object, or where the code is typed. */
  function currentTargetId(): string {
    return game.phase === "EXIT_CODE"
      ? game.day.exitObjectId
      : game.currentScenario.locationObjectId;
  }

  // ------------------------------------------------------------ idle nudge
  // After 60 s without progress, the objective card pulses and the target glows (Section 6).
  const idleNudge = new IdleNudge({
    onNudge: () => {
      hud.setObjectivePulse(true);
      world.interactables.setGlowing([currentTargetId()]);
    },
    onClear: () => hud.setObjectivePulse(false),
  });
  /** Idle time counts only while the player should be finding the next object. */
  function updateIdleNudge(): void {
    const searching =
      game.state === "LOCKDOWN" &&
      !overlayOpen &&
      (game.phase === "EXPLORE" || game.phase === "EXIT_CODE");
    idleNudge.setActive(searching);
  }
  for (const progressEvent of ["phaseChanged", "choiceMade", "flagFound", "hintUsed"] as const) {
    game.events.on(progressEvent, () => {
      idleNudge.progress();
      updateIdleNudge();
    });
  }

  /** The player pressed E on the current scenario's object. */
  function startCurrentScenario(): void {
    if (game.phase === "EXIT_CODE") {
      openKeypad();
    } else {
      world.interactables.setGlowing([]);
      runner.start();
    }
  }

  /** Closes any scenario overlay or panel. */
  function resetScenarios(): void {
    runner.reset();
    hideKeypad();
  }

  // ------------------------------------------------------------ pause menu
  function openPause(): void {
    if (pauseMenu.isOpen || !game.isPlayable || isCinematic() || screens.isOpen) {
      return;
    }
    game.setPaused(true);
    audio.pause(); // voices and sounds freeze with the timer
    pauseMenu.open();
    pauseOpenedAt = performance.now();
    syncWorld();
  }

  function closePause(): void {
    pauseMenu.close();
    game.setPaused(false);
    audio.resume();
    syncWorld();
  }

  pauseMenu.onResume = () => {
    closePause();
    if (!overlayOpen) {
      world.player.lockPointer();
    }
  };
  pauseMenu.onQuit = () => {
    pauseMenu.close();
    audio.resume(); // the screens that follow may play sound
    game.quit(); // records the result, then moves to THANKS
  };

  // Switching to another tab or window pauses the game, as Esc does.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      openPause();
    }
  });

  document.addEventListener("pointerlockchange", () => {
    const locked = world.player.isPointerLocked;
    if (wasPointerLocked && !locked) {
      if (expectingUnlock) {
        expectingUnlock = false; // we released the mouse ourselves
      } else if (autoPause) {
        // Pressing Esc makes the browser release the mouse; that is our "pause" signal.
        openPause();
      }
    }
    wasPointerLocked = locked;
    crosshair.setPointerLocked(locked || pauseMenu.isOpen);
  });

  // --------------------------------------------------------------- keyboard
  function useHint(): void {
    const hint = game.useHint();
    if (hint) {
      hud.showNotice(fill(text.hud.hintUsed, { cost: hint.timePenalty }));
      runner.showHint(hint.flagId); // points at the red flag inside the overlay
    }
  }
  hud.onHintClick = useHint;

  window.addEventListener("keydown", (event) => {
    if (event.repeat) {
      return;
    }
    if (event.code === "Escape") {
      if (pauseMenu.isOpen) {
        if (performance.now() - pauseOpenedAt > ESCAPE_GUARD_MS) {
          closePause();
        }
      } else if (overlayOpen) {
        // With a panel open the mouse is already free, so Esc reaches us as a normal key.
        openPause();
      }
      return;
    }
    if (!game.isPlayable || isCinematic() || game.isPaused || screens.isOpen) {
      return;
    }
    if (event.code === "KeyH") {
      useHint();
    } else if (event.code === "KeyI") {
      if (tutorial.isActive) {
        tutorial.toggleInspect();
      } else {
        runner.toggleInspect();
      }
    } else if (event.code === "Tab") {
      event.preventDefault(); // stop the browser moving focus to the next button
      hud.toggleProgress();
    } else if (event.code === "Enter" && tutorial.isActive) {
      // Enter skips the tutorial, unless it is being used to press a focused button.
      if (!(event.target instanceof HTMLButtonElement)) {
        tutorial.skip();
      }
    }
  });

  // ---------------------------------------------------- world → game → UI
  world.interactables.onTargetChange = (target) => crosshair.setTarget(target);
  world.interactables.onInteract = (id) => {
    if (tutorial.handleInteract(id)) {
      return;
    }
    // In the middle of a scenario, some objects are the choices (drop box, computer, ...).
    const target = worldTargets.get(id);
    if (target) {
      target.choose();
      return;
    }
    // "later" objects show "Not now..." through the wrongOrder event below.
    if (game.checkInteraction(id) === "current") {
      startCurrentScenario();
    }
  };

  game.events.on("wrongOrder", () => {
    hud.showNotice(text.hud.notNow);
    hud.flashObjective();
  });
  game.events.on("timerWarning", () => announce(text.pa.threeMinutes));

  /** Stops the slow camera pan behind the title screen (see titleView.ts). */
  let stopTitleView: (() => void) | undefined;

  game.events.on("stateChanged", ({ to }) => {
    // Tidy up whatever belonged to the state we are leaving.
    stopTitleView?.();
    stopTitleView = undefined;
    if (to !== "LOCKDOWN") {
      resetScenarios(); // e.g. the timer ran out while a panel was open
      world.interactables.setGlowing([]);
    }
    if (to !== "TUTORIAL") {
      tutorial.stop();
    }
    sequences.cancel();
    if (pauseMenu.isOpen && !game.isPlayable) {
      pauseMenu.close();
    }
    screens.show(to);
    syncWorld();
    updateIdleNudge();

    switch (to) {
      case "TITLE": {
        // The office shows through the title screen, with the normal lights on.
        areas.show("office");
        sequences.setLockdownLook(false, 0);
        const reduceMotion =
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        stopTitleView = startTitleView(world.scene, world.player, reduceMotion);
        break;
      }
      case "INTRO":
        // The player will find themselves here when the intro ends.
        areas.show("office");
        world.player.teleport(TUTORIAL_START, TUTORIAL_LOOK_AT);
        sequences.playIntro(() => {
          if (game.state === "INTRO") {
            game.goTo("TUTORIAL");
          }
        });
        break;
      case "TUTORIAL":
        sequences.setLockdownLook(true, 0);
        tutorial.start();
        break;
      case "DAY_BREAK":
        // The "Day 1 complete" screen covers the view; the lights return to normal behind it.
        sequences.setLockdownLook(false, 0);
        break;
      case "DAY_INTRO":
        areas.show("pantry");
        sequences.playDayIntro(() => {
          if (game.state === "DAY_INTRO") {
            game.startLockdown();
          }
        });
        break;
      case "LOCKDOWN": {
        sequences.setLockdownLook(true, 0);
        const area = game.dayIndex === 0 ? "office" : "pantry";
        if (areas.current !== area) {
          // Only after a debug jump: normally the day's opening scene has moved the player.
          areas.show(area);
          if (area === "pantry") {
            world.player.teleport(PANTRY_SEAT, PANTRY_SEAT_LOOK);
          } else {
            world.player.teleport(TUTORIAL_START, TUTORIAL_LOOK_AT);
          }
        }
        const current = scenarioDefs.find((scenario) => scenario.id === game.currentScenario.id);
        const notice = current?.activation?.notice;
        if (notice) {
          hud.showNotice(notice, 6); // "New email from IT Helpdesk"
        }
        break;
      }
      case "FAILED":
        // There is no separate failure scene: the ending screen explains what happened.
        window.setTimeout(() => game.finishFailure(), 0);
        break;
      case "EXIT_SEQUENCE":
        announce(text.pa.lifted);
        sequences.playExit(
          () => {
            if (game.state === "EXIT_SEQUENCE") {
              game.finishExitSequence();
            }
          },
          game.dayIndex === 0 ? OFFICE_EXIT : PANTRY_EXIT,
        );
        break;
    }
  });

  // When a scenario becomes the objective, its object pulses for a while to draw the eye
  // (the laptop "pings", the phone buzzes or rings, the USB drive catches the light).
  let glowTimer = 0;
  game.events.on("phaseChanged", ({ phase }) => {
    window.clearTimeout(glowTimer);
    if (game.state !== "LOCKDOWN") {
      return;
    }
    if (phase === "EXPLORE") {
      world.interactables.setGlowing([game.currentScenario.locationObjectId]);
      glowTimer = window.setTimeout(() => world.interactables.setGlowing([]), TARGET_GLOW_MS);
    } else if (phase === "EXIT_CODE") {
      world.interactables.setGlowing([game.day.exitObjectId]);
      if (game.day.exitObjectId === game.currentScenario.locationObjectId) {
        // Day 2: the code is typed on the laptop that is already open.
        // The runner is still closing its panels, so open the keypad just after.
        window.setTimeout(openKeypad, 0);
      } else {
        // Walk to the keypad: by the exit door (Day 1) or by the pantry door (Day 2).
        const notice = game.dayIndex === 0 ? text.hud.exitCodeNotice : text.hud.exitCodeNoticeDay2;
        hud.showNotice(notice, INSTRUCTION_SECONDS);
      }
    } else {
      world.interactables.setGlowing([]);
    }
  });
  // "Play again": put the office back as it was (USB drive on the floor, NPCs gone),
  // using each hook's own "abandoned" clean-up (Section 8.9, Replay).
  game.events.on("replay", () => {
    areas.show("office");
    setWorldTargets([]);
    world.interactables.setGlowing([]);
    for (const scenario of scenarioDefs) {
      worldHooks({ type: "aborted", scenarioId: scenario.id });
    }
  });

  game.events.on("ended", (result) => console.info("[SAERG] Game ended:", result));

  settings.subscribe((values) => (world.player.sensitivityMultiplier = values.mouseSensitivity));

  // Once per frame: advance the countdown and the scenario clock, then redraw the HUD.
  world.scene.onBeforeRenderObservable.add(() => {
    const elapsedMs = Math.min(engine.getDeltaTime(), MAX_FRAME_SECONDS * 1000);
    game.tick(elapsedMs / 1000);
    if (!game.isPaused) {
      clock.update(elapsedMs);
      idleNudge.tick(elapsedMs / 1000);
    }
    hud.render(game.snapshot());
  });

  // ------------------------------------------------------------------ debug
  // (Set up before the first state change so that fast mode also covers the intro.)
  const query = new URLSearchParams(window.location.search);
  if (DEBUG_FLAGS.debug && query.has("fast")) {
    // ?debug=1&fast=1 speeds up speech, typing and waits inside scenarios.
    clock.scale = FAST_DEBUG_SCALE;
    // Sound would not keep up with 20x speed, so fast mode is silent (subtitles still show).
    audio.enabled = false;
    // Also push the clock from a timer, so a slow frame rate cannot hold a test script up.
    window.setInterval(() => clock.update(20), 20);
  }

  // Loading is finished: BOOT → CONSENT.
  game.goTo("CONSENT");

  if (DEBUG_FLAGS.debug) {
    /** Closes a consequence opened from the debug panel, if one is showing. */
    let closeDebugConsequence: (() => void) | null = null;
    const stopDebugConsequence = (): void => {
      closeDebugConsequence?.();
      closeDebugConsequence = null;
    };

    /** Debug: puts the player at floor point (x, z), looking at (lookX, lookY, lookZ). */
    const placePlayer = (values: number[]): void => {
      if (values.length === 5 && values.every((value) => Number.isFinite(value))) {
        const [x, z, lookX, lookY, lookZ] = values;
        world.player.teleport(new Vector3(x, 0, z), new Vector3(lookX, lookY, lookZ));
      }
    };
    const debugPanel = createDebugPanel(uiRoot, game, {
      getWorldInfo: () => {
        const position = world.player.camera.position;
        return (
          `x ${position.x.toFixed(2)}  z ${position.z.toFixed(2)}\n` +
          `${engine.getFps().toFixed(0)} fps · ${world.scene.getActiveMeshes().length} meshes drawn\n` +
          `analytics: ${analytics.status} · ${analytics.unsent.length} unsent`
        );
      },
      beforeAction: () => {
        stopDebugConsequence();
        resetScenarios();
      },
      playConsequence: (scenarioId) => {
        // Plays the scenario's first consequence without a breach, in the right room.
        const scenario = scenarioDefs.find((def) => def.id === scenarioId);
        const [consequenceId, consequence] = Object.entries(scenario?.consequences ?? {})[0] ?? [];
        if (!scenario || !consequenceId || !consequence) {
          console.warn(`[SAERG debug] No consequence for "${scenarioId}"`);
          return;
        }
        const area = (scenario.day ?? 1) === 2 ? "pantry" : "office";
        if (areas.current !== area) {
          areas.show(area);
          if (area === "pantry") {
            world.player.teleport(PANTRY_SEAT, PANTRY_SEAT_LOOK);
          } else {
            world.player.teleport(TUTORIAL_START, TUTORIAL_LOOK_AT);
          }
        }
        setOverlayOpen(true);
        closeDebugConsequence = showConsequence({ scenarioId, consequenceId, consequence }, () => {
          closeDebugConsequence = null;
          setOverlayOpen(false);
        });
      },
      startScenario: startCurrentScenario,
      useObject: (objectId) => world.interactables.onInteract(objectId),
      useHint,
      chooseOption: (optionId) => runner.chooseOption(optionId),
      startSession: (code) => {
        // Debug shortcut for testing analytics without the consent screen.
        if (!session.hasConsented) {
          session.start(code, () => crypto.randomUUID());
          if (game.state === "CONSENT") {
            game.goTo("TITLE"); // the normal way: analytics starts recording here
          } else {
            startAnalyticsSession(); // the debug panel jumped past the consent screen
          }
        }
      },
      analyticsInfo: () =>
        `analytics: ${analytics.status} · ${analytics.unsent.length} unsent · ${analytics.visitEvents.length} this visit`,
      measureFps: async (seconds) => {
        // Average frames per second over a period, at the current resolution.
        const samples: number[] = [];
        for (let i = 0; i < seconds * 4; i++) {
          await new Promise((resolve) => window.setTimeout(resolve, 250));
          samples.push(engine.getFps());
        }
        const average = samples.reduce((sum, fps) => sum + fps, 0) / samples.length;
        return `${average.toFixed(1)} fps at ${engine.getRenderWidth()}x${engine.getRenderHeight()} (scale 1/${governor.scalingLevel}), ${world.scene.getActiveMeshes().length} meshes drawn, GPU: ${engine.getGlInfo().renderer}`;
      },
      snapshot: () =>
        JSON.stringify({
          state: game.state,
          phase: game.phase,
          scenario: game.currentScenario.id,
          digits: game.scoring.digits,
          day: game.day.day,
          xp: game.totalXp,
          breaches: game.scoring.breaches,
          timeLeft: Math.round(game.timer.timeLeft),
          paused: game.isPaused,
          idleNudge: idleNudge.isNudging,
          events: analytics.visitEvents.map((event) => {
            const detail = event.optionId ?? event.channel ?? event.breachCount ?? "";
            return `${event.event}${detail === "" ? "" : ":" + String(detail)}`;
          }),
        }),
      voiceIds: VOICE_IDS,
      playVoice: (voiceId) => voice.play(voiceId),
      stopVoice: () => voice.stop(),
      checkVoices: async () => {
        // Downloads and decodes every voice file and reports its length (or that it failed).
        const results = await Promise.all(
          VOICE_IDS.map(async (id) => {
            const seconds = await audio.voiceDuration(getVoiceLine(id)?.file ?? "");
            return `${id}:${seconds === null ? "MISSING" : seconds.toFixed(2)}`;
          }),
        );
        return results.join(" ");
      },
      openPause,
      toggleProgress: () => hud.toggleProgress(),
      setAutoPause: (enabled) => (autoPause = enabled),
      placePlayer: (values) => placePlayer(values),
    });

    // ?debug=1&cam=x,z,lookX,lookY,lookZ puts the player somewhere else.
    const cam = query.get("cam")?.split(",").map(Number);
    const moveCamera = (): void => placePlayer(cam ?? []);
    // ?debug=1&overview=1 shows the room from above (through the ceiling).
    if (query.has("overview")) {
      const overview = new FreeCamera("overviewCamera", new Vector3(0, 11, -0.01), world.scene);
      overview.setTarget(Vector3.Zero());
      world.scene.activeCamera = overview;
      world.scene.meshes
        .filter((mesh) => mesh.name.startsWith("Plane.041"))
        .forEach((mesh) => mesh.setEnabled(false));
    }
    // ?debug=1&do=lockdown,safe,... runs debug commands on load (see debugPanel.ts).
    void debugPanel.runScript(query.get("do") ?? "").then(moveCamera);
  }

  // Draw the scene every frame.
  engine.runRenderLoop(() => world.scene.render());
}

void start();
