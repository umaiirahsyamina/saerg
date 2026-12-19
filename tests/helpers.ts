import scenariosJson from "../src/data/scenarios.json";
import type { DayInfo, ScenarioInfo } from "../src/core/types";

/** The six real scenarios from scenarios.json, as the core logic sees them. */
export const SCENARIOS = scenariosJson.scenarios as ScenarioInfo[];

/** The two days from scenarios.json. */
export const DAYS = scenariosJson.days as DayInfo[];

/** Scenario IDs in play order. */
export const IDS = SCENARIOS.map((scenario) => scenario.id);
