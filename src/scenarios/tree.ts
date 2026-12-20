/**
 * tree.ts — pure helpers for checking a scenario's decision tree.
 *
 * `validateScenario` catches mistakes in scenarios.json (a `next` that points
 * nowhere, a missing voice line, ...). `listPaths` walks every possible route
 * through the tree, which the unit tests and the test plan use to prove that
 * every option reaches the outcome the specification asks for.
 */
import type { Outcome } from "../core/types";
import { consequenceProblems } from "./consequences/beats";
import { BACK, type NodeDef, type OptionDef, type ScenarioDef } from "./types";

/** One complete route through a scenario, ending in an outcome. */
export interface ScenarioPath {
  /** IDs of the options chosen, in order. */
  optionIds: string[];
  /** IDs of the nodes visited, in order. */
  nodeIds: string[];
  outcome: Outcome;
  /** The option that produced the outcome. */
  finalOption: OptionDef;
}

/** The node an option or auto-advance leads to, resolving "@back". */
function resolveNext(next: string, previousNodeId: string | null): string | null {
  return next === BACK ? previousNodeId : next;
}

/**
 * Lists every route from the start node to an outcome.
 * Routes never visit the same node twice, so "@back" loops (dialer → cancel) end the route.
 */
export function listPaths(scenario: ScenarioDef): ScenarioPath[] {
  return scenario.startNode ? listPathsFrom(scenario, scenario.startNode) : [];
}

/**
 * Lists every route that starts at a given node, e.g. the retries after an unsafe
 * choice, which start again at the node where that choice was made.
 */
export function listPathsFrom(scenario: ScenarioDef, startNodeId: string): ScenarioPath[] {
  const nodes = scenario.nodes ?? {};
  const paths: ScenarioPath[] = [];

  function walk(
    nodeId: string,
    previousNodeId: string | null,
    optionIds: string[],
    nodeIds: string[],
  ): void {
    const node: NodeDef | undefined = nodes[nodeId];
    if (!node || nodeIds.includes(nodeId)) {
      return;
    }
    const visited = [...nodeIds, nodeId];

    if (node.autoNext) {
      walk(node.autoNext, nodeId, optionIds, visited);
    }
    for (const option of node.options) {
      const chosen = [...optionIds, option.id];
      if (option.outcome) {
        paths.push({
          optionIds: chosen,
          nodeIds: visited,
          outcome: option.outcome,
          finalOption: option,
        });
      } else if (option.next) {
        const target = resolveNext(option.next, previousNodeId);
        if (target) {
          walk(target, nodeId, chosen, visited);
        }
      }
    }
  }

  walk(startNodeId, null, [], []);
  return paths;
}

/**
 * Checks a scenario for mistakes.
 * @param voiceIds every voice ID that exists in voice.json.
 * @returns a list of problems in plain words; empty means the scenario is valid.
 */
export function validateScenario(scenario: ScenarioDef, voiceIds: Set<string>): string[] {
  const problems: string[] = [];
  const nodes = scenario.nodes;
  if (!nodes) {
    return problems; // a scenario without a tree uses the stand-in flow
  }
  const where = (nodeId: string, optionId?: string): string =>
    `${scenario.id}/${nodeId}${optionId ? `/${optionId}` : ""}`;

  if (!scenario.startNode || !nodes[scenario.startNode]) {
    problems.push(`${scenario.id}: startNode "${scenario.startNode}" does not exist`);
  }
  if (!scenario.overlay) {
    problems.push(`${scenario.id}: has nodes but no overlay`);
  }

  const checkVoice = (voiceId: string | undefined, place: string): void => {
    if (voiceId && !voiceIds.has(voiceId)) {
      problems.push(`${place}: unknown voice line "${voiceId}"`);
    }
  };
  const checkTarget = (target: string | undefined, place: string): void => {
    if (target && target !== BACK && !nodes[target]) {
      problems.push(`${place}: leads to missing node "${target}"`);
    }
  };

  const optionIds = new Set<string>();
  for (const [nodeId, node] of Object.entries(nodes)) {
    node.speakerLines?.forEach((voiceId) => checkVoice(voiceId, where(nodeId)));
    checkVoice(node.idle?.voice, where(nodeId));
    checkTarget(node.autoNext, where(nodeId));
    if (node.options.length === 0 && !node.autoNext) {
      problems.push(`${where(nodeId)}: has no options and no autoNext (a dead end)`);
    }

    for (const option of node.options) {
      const place = where(nodeId, option.id);
      if (optionIds.has(option.id)) {
        problems.push(`${place}: option id is used twice in this scenario`);
      }
      optionIds.add(option.id);

      if (Boolean(option.next) === Boolean(option.outcome)) {
        problems.push(`${place}: needs exactly one of "next" or "outcome"`);
      }
      checkTarget(option.next, place);
      checkVoice(option.feedbackVoice, place);
      if (option.outcome === "unsafe") {
        if (!option.consequenceId || !scenario.consequences?.[option.consequenceId]) {
          problems.push(`${place}: unsafe option needs an existing consequenceId`);
        }
      }
    }
  }

  // Every node must be reachable, otherwise it is dead content.
  const reachable = new Set<string>();
  const queue = scenario.startNode ? [scenario.startNode] : [];
  while (queue.length > 0) {
    const nodeId = queue.pop() as string;
    if (reachable.has(nodeId) || !nodes[nodeId]) {
      continue;
    }
    reachable.add(nodeId);
    const node = nodes[nodeId];
    const targets = [node.autoNext, ...node.options.map((option) => option.next)];
    targets.forEach((target) => target && target !== BACK && queue.push(target));
  }
  for (const nodeId of Object.keys(nodes)) {
    if (!reachable.has(nodeId)) {
      problems.push(`${where(nodeId)}: can never be reached`);
    }
  }

  // Debrief order must only name real flags.
  const flagIds = new Set(scenario.redFlags.map((flag) => flag.id));
  for (const flagId of scenario.debrief.flagsOrder ?? []) {
    if (!flagIds.has(flagId)) {
      problems.push(`${scenario.id}: debrief.flagsOrder names unknown flag "${flagId}"`);
    }
  }

  // Every animated consequence must have valid beats lasting 6–10 s (Milestone 10).
  for (const [consequenceId, consequence] of Object.entries(scenario.consequences ?? {})) {
    for (const problem of consequenceProblems(scenario.id, consequence)) {
      problems.push(`${scenario.id}: consequence "${consequenceId}" ${problem}`);
    }
  }
  return problems;
}
