/**
 * beats.ts — the rules for animated consequences (Milestone 10). Pure logic, unit-tested.
 *
 * After an unsafe choice the player watches a short scene that shows what the
 * attacker does next. Each scene is a list of "beats" in scenarios.json:
 *
 *   { "action": "passwordFlies", "caption": "Your password is sent…", "ms": 2500 }
 *
 *   action   which visual step to play; each scenario's scene file (in this folder)
 *            knows a fixed set of actions, listed in CONSEQUENCE_ACTIONS below
 *   caption  the sentence shown on screen during the beat (works with sound off)
 *   ms       how long the beat lasts, in milliseconds of game time
 *   value    optional data the action draws (an amount, a file name, a timestamp…)
 *   detail   optional second piece of text the action draws
 *
 * Several items in `value` or `detail` are separated by "|".
 */
import type { ConsequenceDef } from "../types";

/** One step of an animated consequence. */
export interface BeatDef {
  action: string;
  caption: string;
  ms: number;
  value?: string;
  detail?: string;
}

/** The actions each scenario's scene can play, in the order they are normally used. */
export const CONSEQUENCE_ACTIONS = {
  phishing: ["passwordFlies", "inboxSpread", "accountTakenOver"],
  baiting: ["fileOpens", "filesLock", "monitorsTurnRed", "ransomNote"],
  tailgating: ["walksIn", "cctvReplay", "walksOut"],
  smishing: ["balanceDrains", "balanceZero", "totalLost"],
  vishing: ["moneyLeaves", "muleSplit", "howFast"],
  shoulderSurfing: ["danielsView", "danielLeaves", "newSignIn"],
} as const;

export type ConsequenceScenarioId = keyof typeof CONSEQUENCE_ACTIONS;

/** A whole scene must last 6–10 seconds (the brief for Milestone 10). */
export const MIN_TOTAL_MS = 6000;
export const MAX_TOTAL_MS = 10000;
/** 3–4 beats of about 2–3 seconds each. */
export const MIN_BEATS = 3;
export const MAX_BEATS = 4;
/** The Skip button appears after this long, the first time a scene plays. */
export const SKIP_AFTER_MS = 2000;

/** The total length of a scene in milliseconds. */
export function totalMs(beats: BeatDef[]): number {
  return beats.reduce((sum, beat) => sum + beat.ms, 0);
}

/** When each beat starts, in milliseconds from the start of the scene. */
export function beatStarts(beats: BeatDef[]): number[] {
  const starts: number[] = [];
  let time = 0;
  for (const beat of beats) {
    starts.push(time);
    time += beat.ms;
  }
  return starts;
}

/**
 * How long to wait before showing Skip. A scene the player has already
 * watched (a breach on a retry) can be skipped at once.
 */
export function skipDelayMs(alreadySeen: boolean): number {
  return alreadySeen ? 0 : SKIP_AFTER_MS;
}

/** The actions a scenario's scene knows (empty for an unknown scenario). */
export function knownActions(scenarioId: string): readonly string[] {
  return scenarioId in CONSEQUENCE_ACTIONS
    ? CONSEQUENCE_ACTIONS[scenarioId as ConsequenceScenarioId]
    : [];
}

/** Every mistake in one consequence of scenarios.json, as readable sentences. */
export function consequenceProblems(scenarioId: string, consequence: ConsequenceDef): string[] {
  const problems: string[] = [];
  const beats = consequence.beats ?? [];
  if (!consequence.title?.trim()) problems.push("has no title");
  if (!consequence.message?.trim()) problems.push("has no closing message");
  if (beats.length < MIN_BEATS || beats.length > MAX_BEATS) {
    problems.push(`has ${beats.length} beats (needs ${MIN_BEATS}–${MAX_BEATS})`);
  }
  const actions = knownActions(scenarioId);
  beats.forEach((beat, index) => {
    const place = `beat ${index + 1}`;
    if (!actions.includes(beat.action)) {
      problems.push(`${place}: unknown action "${beat.action}" for ${scenarioId}`);
    }
    if (!beat.caption?.trim()) problems.push(`${place}: has no caption`);
    if (!(beat.ms > 0)) problems.push(`${place}: needs a length in ms`);
  });
  const total = totalMs(beats);
  if (total < MIN_TOTAL_MS || total > MAX_TOTAL_MS) {
    problems.push(`lasts ${total} ms (needs ${MIN_TOTAL_MS}–${MAX_TOTAL_MS})`);
  }
  return problems;
}
